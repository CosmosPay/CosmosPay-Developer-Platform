/* What GET /api/explorer/account answers the Cosmos Explorer about the signed-in person: their
   organizations, those organizations' wallets and their latest charges. Pure (the route reads the
   database and the Payments API and hands the rows here), so the unit tests cover every mapping.

   WHO THE CALLER IS. The explorer's token `sub` is an Authentik user UUID, and this platform's
   Authentik provider (Better Auth's `ak`, src/lib/auth.ts) uses the same `sub_mode`, so the caller
   is the user of the one `account` row with `providerId = "ak"` and `accountId = sub`. That is the
   only way: never by email (accounts were taken over through email identity on 2026-10-11, see
   src/lib/auth.ts and src/lib/auth-linking.ts). No row, or rows of more than one user, is nobody.

   WHAT THEY SEE. What the dashboard shows that member, and no more:
   - every organization they own or are a member of (`listForUser`), any role;
   - those organizations' wallets (Settings lists them to any member);
   - the charges of their own Payments API consumer (`cosmos_<userId>`), which is the list the
     dashboard's Payments view reads for them in any of their organizations (payments belong to the
     account that created them, not to the organization). A charge is attributed to the
     organization whose wallet receives it (the dashboard only creates links paying into one of the
     organization's wallets); one paying elsewhere (made with an API key) has `organizationId: null`.
     Its product is the one product whose name is the link's message, which is what the dashboard's
     "sell" writes there; anything else has none. */
import { normalizeWalletAddress } from "@/lib/org-wallets";
import { NETWORK_NATIVE_CODES, isNetwork, tierOf, type NetworkId } from "@/lib/chains";
import { explorerNetworkId, type ExplorerNetworkId } from "@/lib/explorer/networks";
import type { PaymentIntent, Product } from "@/lib/cosmos";

/** Better Auth's provider id for this platform's Authentik sign-in (src/lib/auth.ts). */
export const AUTHENTIK_PROVIDER_ID = "ak";
/** How many charges the answer carries, newest first, across environments. */
export const EXPLORER_PAYMENTS_LIMIT = 50;

export interface ExplorerOrganization {
  id: string;
  name: string;
}

export interface ExplorerWallet {
  /** The network as this platform stores it (`NetworkId`, src/lib/chains.ts). */
  chain: string;
  /** The explorer's network id: the mainnet's (an organization wallet records no test network), or null where the explorer has none. */
  network: ExplorerNetworkId | null;
  address: string;
  label: string | null;
  source: "organization";
  organizationId: string;
}

export interface ExplorerPayment {
  id: string;
  /** The caller's organization whose wallet receives it; null when none of theirs does. */
  organizationId: string | null;
  product: { id: string; name: string } | null;
  /** `payment-link` (a link any wallet pays) or `transaction` (a Stellar transaction built for a known payer). */
  kind: "payment-link" | "transaction";
  network: ExplorerNetworkId | null;
  txHash: string | null;
  /** Decimal string in the asset's units; null for a link whose payer types the amount. */
  amount: string | null;
  asset: string | null;
  /** The Payments API's status, lower-cased: pending, submitted, succeeded, failed, cancelled, expired. */
  status: string;
  createdAt: string;
}

export interface ExplorerAccount {
  organizations: ExplorerOrganization[];
  wallets: ExplorerWallet[];
  payments: ExplorerPayment[];
  /** Present (true) when a source could not be read and the lists may be incomplete. */
  partial?: true;
}

export function emptyExplorerAccount(): ExplorerAccount {
  return { organizations: [], wallets: [], payments: [] };
}

/* ------------------------------------------------------------ the caller */

/** The only query that finds the caller: the `ak` account whose `accountId` is the token's `sub`. */
export function akAccountQuery(sub: string) {
  return {
    where: { providerId: AUTHENTIK_PROVIDER_ID, accountId: sub },
    select: { userId: true },
    take: 10,
  } as const;
}

export type AkAccountQuery = ReturnType<typeof akAccountQuery>;

/** The user the rows name, or null for none or for rows of more than one user (fail closed). */
export function userIdFromAccounts(rows: readonly { userId: string }[]): string | null {
  const ids = new Set(rows.map((r) => r.userId).filter((id) => typeof id === "string" && id.length > 0));
  return ids.size === 1 ? [...ids][0] : null;
}

/** The caller's user id: `findMany` is `prisma.account.findMany` (the route's), given only {@link akAccountQuery}. */
export async function findExplorerUserId(
  findMany: (query: AkAccountQuery) => Promise<readonly { userId: string }[]>,
  sub: string,
): Promise<string | null> {
  if (!sub) return null;
  return userIdFromAccounts(await findMany(akAccountQuery(sub)));
}

/* ------------------------------------------------- organizations, wallets */

export function toExplorerOrganizations(orgs: readonly { id: string; name: string }[]): ExplorerOrganization[] {
  return orgs.map((o) => ({ id: o.id, name: o.name }));
}

export interface WalletRow {
  orgId: string;
  chain: string;
  address: string;
  label: string | null;
}

/** The wallets in the organizations' order (the caller's memberships, oldest first), each organization's oldest first. */
export function toExplorerWallets(rows: readonly WalletRow[], orgOrder: readonly string[]): ExplorerWallet[] {
  const rank = new Map(orgOrder.map((id, i) => [id, i]));
  return rows
    .filter((w) => rank.has(w.orgId))
    .map((w, i) => ({ w, i }))
    .sort((a, b) => rank.get(a.w.orgId)! - rank.get(b.w.orgId)! || a.i - b.i)
    .map(({ w }) => ({
      chain: w.chain,
      network: explorerNetworkId(w.chain, "public"),
      address: w.address,
      label: w.label?.trim() || null,
      source: "organization" as const,
      organizationId: w.orgId,
    }));
}

/* ------------------------------------------------------------- payments */

export type IntentInput = Pick<PaymentIntent, "id" | "kind" | "chain" | "network" | "status" | "destination" | "amount" | "asset" | "txHash" | "msg" | "createdAt">;
export type ProductInput = Pick<Product, "id" | "name">;

/** One Payments API environment's reads for the caller: its charges and its products. */
export interface PaymentSource {
  intents: readonly IntentInput[];
  products: readonly ProductInput[];
}

const walletKey = (chain: string, address: string) => `${chain}\u0000${isNetwork(chain) ? normalizeWalletAddress(chain, address) : address.trim()}`;

/** Who receives on each wallet: the first of the caller's organizations (in their order) holding it. */
function receivers(wallets: readonly ExplorerWallet[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const w of wallets) {
    const key = walletKey(w.chain, w.address);
    if (!map.has(key)) map.set(key, w.organizationId);
  }
  return map;
}

/** The one product whose name is the link's message (what the dashboard's "sell" writes), else null. */
export function productOf(intent: Pick<IntentInput, "msg">, products: readonly ProductInput[]): { id: string; name: string } | null {
  const msg = typeof intent.msg === "string" ? intent.msg.trim() : "";
  if (!msg) return null;
  const hits = products.filter((p) => typeof p.name === "string" && p.name.trim() === msg);
  return hits.length === 1 ? { id: hits[0].id, name: hits[0].name } : null;
}

/** The asset's code: the network's coin for "native" (or nothing), the code before an issuer. */
export function assetCode(chain: string, asset: string | null | undefined): string | null {
  const raw = typeof asset === "string" ? asset.trim() : "";
  if (!raw || raw === "native") return isNetwork(chain) ? NETWORK_NATIVE_CODES[chain as NetworkId] : null;
  return raw.split(":")[0] || null;
}

const DECIMAL = /^\d+(\.\d+)?$/;

function toPayment(intent: IntentInput, products: readonly ProductInput[], receiving: Map<string, string>): ExplorerPayment | null {
  const created = typeof intent.createdAt === "string" ? Date.parse(intent.createdAt) : Number.NaN;
  if (typeof intent.id !== "string" || !intent.id || Number.isNaN(created)) return null;
  const chain = typeof intent.chain === "string" ? intent.chain : "";
  const destination = typeof intent.destination === "string" ? intent.destination : "";
  const amount = typeof intent.amount === "string" && DECIMAL.test(intent.amount.trim()) ? intent.amount.trim() : null;
  const txHash = typeof intent.txHash === "string" && intent.txHash.trim() ? intent.txHash.trim() : null;
  return {
    id: intent.id,
    organizationId: (destination && receiving.get(walletKey(chain, destination))) || null,
    product: productOf(intent, products),
    kind: intent.kind === "TX" ? "transaction" : "payment-link",
    network: explorerNetworkId(chain, tierOf(intent.network)),
    txHash,
    amount,
    asset: assetCode(chain, intent.asset),
    status: typeof intent.status === "string" ? intent.status.toLowerCase() : "unknown",
    createdAt: new Date(created).toISOString(),
  };
}

/**
 * The latest charges across the sources (mainnet and the sandbox), newest first, at most `limit`,
 * each matched to its receiving organization and its product (the product of its own environment).
 */
export function toExplorerPayments(sources: readonly PaymentSource[], wallets: readonly ExplorerWallet[], limit = EXPLORER_PAYMENTS_LIMIT): ExplorerPayment[] {
  const receiving = receivers(wallets);
  const seen = new Set<string>();
  const all: ExplorerPayment[] = [];
  for (const source of sources) {
    for (const intent of source.intents) {
      const payment = toPayment(intent, source.products, receiving);
      if (!payment || seen.has(payment.id)) continue;
      seen.add(payment.id);
      all.push(payment);
    }
  }
  return all
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, Math.max(0, limit));
}

/* ------------------------------------------------------------- answer */

export function buildExplorerAccount(input: {
  organizations: readonly { id: string; name: string }[];
  wallets: readonly WalletRow[];
  sources: readonly PaymentSource[];
  partial: boolean;
}): ExplorerAccount {
  const organizations = toExplorerOrganizations(input.organizations);
  const wallets = toExplorerWallets(input.wallets, organizations.map((o) => o.id));
  const payments = toExplorerPayments(input.sources, wallets);
  return input.partial ? { organizations, wallets, payments, partial: true } : { organizations, wallets, payments };
}

/** A promise that rejects after `ms`, so one slow source cannot hold the whole answer. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
