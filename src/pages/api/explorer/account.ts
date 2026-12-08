/* GET /api/explorer/account: the Cosmos Explorer's (explorer.cosmospay.lat) read of the person signed
   in there: their organizations, those organizations' wallets and their latest 50 charges.

   Server to server. The explorer's server calls it on the VPS's loopback with its user's Authentik
   access token as `Authorization: Bearer`; no cookie is read, the middleware gives it no CORS
   (src/lib/server-only-routes.ts), and it may also answer on the platform's public host, where the
   token is the only thing that admits a call. How the token is checked and why `sub` is the only
   way to the account: src/lib/explorer/token.ts and src/lib/explorer/account.ts.

   Answers (always `Cache-Control: no-store`): 200 with the caller's own data (empty lists for a
   token whose `sub` has no account here), 401 `invalid_token` for any token problem (never which
   check failed), 429 `rate_limited`, 503 `explorer_link_disabled` while EXPLORER_OIDC_ISSUER or
   EXPLORER_OIDC_CLIENT_ID is unset, 503 `explorer_auth_unavailable` when Authentik's keys cannot
   be read. A Payments API source that fails or is slow leaves its charges out and adds
   `"partial": true`. The JSON is the explorer's contract, outside the API's envelope. */
import type { APIRoute } from "astro";
import { EXPLORER_OIDC_CLIENT_ID, EXPLORER_OIDC_ISSUER } from "astro:env/server";
import type { JWTVerifyGetKey } from "jose";
import { prisma } from "@/lib/prisma";
import { listForUser } from "@/lib/organizations";
import { cosmos, cosmosProducts, type CosmosEnv } from "@/lib/cosmos";
import { allow, withinBudget, type RatePolicy } from "@/lib/rate-limit";
import { rateKey } from "@/lib/payments/contact";
import { bearerToken, createExplorerKeys, explorerOidcConfig, verifyExplorerToken } from "@/lib/explorer/token";
import {
  EXPLORER_PAYMENTS_LIMIT,
  buildExplorerAccount,
  emptyExplorerAccount,
  findExplorerUserId,
  withTimeout,
  type PaymentSource,
  type WalletRow,
} from "@/lib/explorer/account";

/* Before the token is checked: per calling address (the explorer's server is one address on the
   loopback, so this is its whole budget) and everyone together. After: per person. */
const PER_ADDRESS: RatePolicy = { limit: 300, windowMs: 60_000 };
const EVERYONE: RatePolicy = { limit: 600, windowMs: 60_000 };
const PER_SUBJECT: RatePolicy = { limit: 30, windowMs: 60_000 };
/* How long one Payments API read may take before its source counts as unreachable. */
const SOURCE_TIMEOUT_MS = 5_000;
/* Mainnet first: both are read, and the answer is the newest charges across the two. */
const ENVIRONMENTS: CosmosEnv[] = ["prod", "dev"];

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

function answer(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...headers } });
}

const refuse = (status: number, error: string, headers: Record<string, string> = {}) => answer({ error }, status, headers);
const invalidToken = () => refuse(401, "invalid_token", { "WWW-Authenticate": 'Bearer error="invalid_token"' });

/* One key lookup per issuer for the life of the process: jose caches the key set inside it. */
let keysFor: { issuer: string; keys: JWTVerifyGetKey } | null = null;
function issuerKeys(issuer: string): JWTVerifyGetKey {
  if (keysFor?.issuer !== issuer) keysFor = { issuer, keys: createExplorerKeys(issuer) };
  return keysFor.keys;
}

let warnedDisabled = false;

/* One environment's charges and products of the caller's consumer, each read on its own: a failed
   product list still leaves the charges (with no product), and says the answer is partial. */
async function paymentSource(userId: string, env: CosmosEnv): Promise<{ source: PaymentSource; partial: boolean }> {
  const [intents, products] = await Promise.allSettled([
    withTimeout(cosmos.list(userId, env, { take: EXPLORER_PAYMENTS_LIMIT }), SOURCE_TIMEOUT_MS),
    withTimeout(cosmosProducts.list(userId, env), SOURCE_TIMEOUT_MS),
  ]);
  const rows = intents.status === "fulfilled" && Array.isArray(intents.value?.data) ? intents.value.data : null;
  const catalog = products.status === "fulfilled" && Array.isArray(products.value?.data) ? products.value.data : null;
  if (!rows || !catalog) {
    const reason = intents.status === "rejected" ? intents.reason : products.status === "rejected" ? products.reason : "unexpected shape";
    console.warn(`[explorer] ${env} payments source incomplete: ${(reason as Error)?.message ?? reason}`);
  }
  return { source: { intents: rows ?? [], products: catalog ?? [] }, partial: !rows || !catalog };
}

export const GET: APIRoute = async (ctx) => {
  if (!withinBudget("explorer-account", rateKey(ctx.request.headers, ctx.clientAddress), PER_ADDRESS, EVERYONE)) {
    return refuse(429, "rate_limited", { "Retry-After": "60" });
  }

  const config = explorerOidcConfig(EXPLORER_OIDC_ISSUER, EXPLORER_OIDC_CLIENT_ID);
  if (!config) {
    if (!warnedDisabled) {
      warnedDisabled = true;
      console.warn("[explorer] EXPLORER_OIDC_ISSUER / EXPLORER_OIDC_CLIENT_ID unset or invalid: the explorer link is off");
    }
    return refuse(503, "explorer_link_disabled");
  }

  const token = bearerToken(ctx.request.headers.get("authorization"));
  if (!token) return invalidToken();

  const verified = await verifyExplorerToken(token, { ...config, keys: issuerKeys(config.issuer) });
  if (!verified.ok) {
    if (verified.error === "unavailable") {
      console.warn("[explorer] Authentik's signing keys could not be read");
      return refuse(503, "explorer_auth_unavailable", { "Retry-After": "30" });
    }
    return invalidToken();
  }
  if (!allow("explorer-account-subject", verified.subject, PER_SUBJECT)) {
    return refuse(429, "rate_limited", { "Retry-After": "60" });
  }

  try {
    // The `ak` account whose accountId is the token's `sub`, and nothing else (never the email).
    const userId = await findExplorerUserId((query) => prisma.account.findMany(query), verified.subject);
    if (!userId) return answer(emptyExplorerAccount());

    const organizations = await listForUser(userId);
    const orgIds = organizations.map((o) => o.id);

    const [walletRows, ...sources] = await Promise.all([
      orgIds.length
        ? prisma.organizationWallet
            .findMany({
              where: { orgId: { in: orgIds } },
              select: { orgId: true, chain: true, address: true, label: true },
              orderBy: { createdAt: "asc" },
            })
            .then((rows): WalletRow[] | null => rows)
            .catch((err: unknown): null => {
              console.warn(`[explorer] organization wallets unreadable: ${(err as Error)?.message ?? err}`);
              return null;
            })
        : Promise.resolve<WalletRow[]>([]),
      ...ENVIRONMENTS.map((env) => paymentSource(userId, env)),
    ]);

    return answer(
      buildExplorerAccount({
        organizations,
        wallets: walletRows ?? [],
        sources: sources.map((s) => s.source),
        partial: walletRows === null || sources.some((s) => s.partial),
      }),
    );
  } catch (err) {
    // Name and code only (a driver's message can be empty, e.g. an AggregateError on connect).
    const e = err as { name?: string; code?: string; message?: string };
    console.error(`[explorer] account read failed: ${e?.name ?? "Error"} ${e?.code ?? ""} ${e?.message ?? ""}`.trim());
    return refuse(500, "internal_error");
  }
};
