/* Zod schemas for the dashboard's wallet-app proxy routes (src/pages/api/wallet-apps/**).
   They mirror the community server's DTOs (`/v1/wallet-apps`); the upstream re-validates
   everything (origins byte for byte, return URLs, the per-organization limit), so these give
   fast, friendly errors and keep junk off the wire.

   `z` comes from @/lib/openapi/zod, not from "zod": the extension that adds `.openapi()` is
   not retroactive under zod v4, and the registration in ./wallet-apps/openapi.ts documents
   these schemas. */
import { z } from "@/lib/openapi/zod";
import { CHAINS, PAYMENT_NETWORK_IDS, PAYMENT_NETWORK_NAMES, isChain, type Chain, type NetworkId } from "@/lib/chains";

/** The sign-in methods an app may offer. X and Discord appear once the deployment has them. */
export const WALLET_APP_METHODS = ["google", "github", "email", "x", "discord"] as const;
/** `isolated`: a wallet per app. `shared`: the person's own Cosmos Pay Wallet. Fixed at creation. */
export const WALLET_APP_MODES = ["isolated", "shared"] as const;
export const WALLET_APP_STATUSES = ["active", "disabled"] as const;
/** Where Cosmos Pay's review of a `shared` app stands. An `isolated` app has none. */
export const WALLET_APP_REVIEWS = ["pending", "approved", "rejected"] as const;
/* The networks no wallet signs in on: Aleo's only signature verifier is GPL (declined,
   2026-11-16), so the community server refuses it (`WALLET_UNSIGNABLE_NETWORKS`). */
const WALLET_UNSIGNABLE_NETWORKS = ["aleo"] as const;
export type WalletAppChain = Exclude<NetworkId, (typeof WALLET_UNSIGNABLE_NETWORKS)[number]>;
/* The networks an app's users hold wallets on (product owner, 2026-12-06: not only Stellar;
   2026-12-16: every network swaps reach, not four). An isolated app takes any network a payment
   settles on but Aleo (the community server's `WALLET_CHAINS`), each signed the way its own
   wallets sign a message; a shared app only the four the Cosmos Pay Wallet holds keys on
   (`CHAINS`), since its users sign in with that wallet. Screens list them by name, so none comes
   first for being one of ours. A create that names none gets Stellar on the server. */
export const WALLET_APP_CHAINS: readonly WalletAppChain[] = PAYMENT_NETWORK_IDS.filter(
  (n): n is WalletAppChain => !(WALLET_UNSIGNABLE_NETWORKS as readonly string[]).includes(n),
);
export const WALLET_APP_SHARED_CHAINS: readonly Chain[] = CHAINS;
const byName = (a: WalletAppChain, b: WalletAppChain) => PAYMENT_NETWORK_NAMES[a].localeCompare(PAYMENT_NETWORK_NAMES[b], "en");
export const WALLET_APP_CHAINS_BY_NAME: readonly WalletAppChain[] = [...WALLET_APP_CHAINS].sort(byName);
/** The networks an app of this mode may pick, by name. */
export function walletAppChainsFor(mode: string): readonly WalletAppChain[] {
  return mode === "shared" ? WALLET_APP_CHAINS_BY_NAME.filter((c) => isChain(c)) : WALLET_APP_CHAINS_BY_NAME;
}
/** Why a list of networks does not suit an app of this mode, or null. */
export function chainsProblem(mode: string, chains: readonly string[]): string | null {
  const allowed: readonly string[] = mode === "shared" ? WALLET_APP_SHARED_CHAINS : WALLET_APP_CHAINS;
  if (!chains.length || new Set(chains).size !== chains.length || chains.some((c) => !allowed.includes(c))) {
    return `chains must be some of ${allowed.join(", ")}, each once`;
  }
  return null;
}
/** The methods an app may bring its own OAuth client for; without one they are Cosmos Pay's sign-in. */
export const WALLET_APP_OAUTH_METHODS = ["google", "github"] as const;

/** The server's limits (`wallet-apps.constants.ts` on the community server). */
export const WALLET_APP_NAME_MAX = 60;
export const WALLET_APP_MAX_ORIGINS = 20;
export const WALLET_APP_MAX_RETURN_URLS = 20;
export const WALLET_APP_MAX_PER_ORG = 20;
/** What the developer tells Cosmos Pay about a shared app, and an operator's note on a refusal. */
export const WALLET_APP_REVIEW_REQUEST_MIN = 20;
export const WALLET_APP_REVIEW_REQUEST_MAX = 1000;
export const WALLET_APP_REVIEW_NOTE_MIN = 5;
export const WALLET_APP_REVIEW_NOTE_MAX = 1000;
export const WALLET_APP_OAUTH_CLIENT_ID_MAX = 200;
export const WALLET_APP_OAUTH_CLIENT_SECRET_MAX = 500;

export type WalletAppMethod = (typeof WALLET_APP_METHODS)[number];
export type WalletAppMode = (typeof WALLET_APP_MODES)[number];
export type WalletAppOAuthMethod = (typeof WALLET_APP_OAUTH_METHODS)[number];

export function isOauthMethod(value: string): value is WalletAppOAuthMethod {
  return (WALLET_APP_OAUTH_METHODS as readonly string[]).includes(value);
}

// No control characters: the name goes into the sign-in email's subject.
const appName = z.string().trim().min(1).max(WALLET_APP_NAME_MAX).regex(/^[^\p{Cc}]+$/u);
const logoUrl = z.string().trim().url().max(500).startsWith("https://");
const origin = z.string().trim().min(1).max(200);
const returnUrl = z.string().trim().min(1).max(2048);
const methods = z.array(z.enum(WALLET_APP_METHODS)).min(1).max(WALLET_APP_METHODS.length);
const chains = z
  .array(z.enum(WALLET_APP_CHAINS as [WalletAppChain, ...WalletAppChain[]]))
  .min(1)
  .max(WALLET_APP_CHAINS.length)
  .refine((list) => new Set(list).size === list.length, { message: "Each chain once" });

const reviewRequest = z.string().trim().min(WALLET_APP_REVIEW_REQUEST_MIN).max(WALLET_APP_REVIEW_REQUEST_MAX);

/* A shared app reaches people's own Cosmos Pay Wallet, so Cosmos Pay approves it first: its
   create says what the app is and why it needs that wallet. An isolated app sends none. */
export const createWalletAppBodySchema = z
  .object({
    name: appName,
    logoUrl: logoUrl.optional(),
    mode: z.enum(WALLET_APP_MODES),
    allowedOrigins: z.array(origin).min(1).max(WALLET_APP_MAX_ORIGINS),
    returnUrls: z.array(returnUrl).max(WALLET_APP_MAX_RETURN_URLS).optional(),
    methods,
    chains: chains.optional(),
    reviewRequest: reviewRequest.optional(),
  })
  .refine((b) => (b.mode === "shared") === (b.reviewRequest !== undefined), {
    message: "A shared app needs reviewRequest; an isolated app takes none",
    path: ["reviewRequest"],
  })
  .refine((b) => b.mode !== "shared" || !b.chains || b.chains.every((c) => isChain(c)), {
    message: `A shared app holds wallets on ${WALLET_APP_SHARED_CHAINS.join(", ")} only`,
    path: ["chains"],
  });

export const updateWalletAppBodySchema = z.object({
  name: appName.optional(),
  logoUrl: logoUrl.optional(),
  allowedOrigins: z.array(origin).min(1).max(WALLET_APP_MAX_ORIGINS).optional(),
  returnUrls: z.array(returnUrl).max(WALLET_APP_MAX_RETURN_URLS).optional(),
  methods: methods.optional(),
  chains: chains.optional(),
  status: z.enum(WALLET_APP_STATUSES).optional(),
});

/** Asks Cosmos Pay again, after a refusal or to change what a pending request says. */
export const requestWalletAppReviewBodySchema = z.object({ request: reviewRequest });

/** `revokePrevious`: drop the key in use at once, signing out every token it signed. */
export const rotateWalletAppKeyBodySchema = z.object({ revokePrevious: z.boolean().optional() });

/* The developer's own Google or GitHub OAuth client. The secret goes to the sign-in provider and
   is never stored or shown again: the read answers the client id only. */
const noSpaces = /^\S+$/;
export const saveWalletAppOAuthClientBodySchema = z.object({
  clientId: z.string().trim().min(1).max(WALLET_APP_OAUTH_CLIENT_ID_MAX).regex(noSpaces),
  clientSecret: z.string().trim().min(1).max(WALLET_APP_OAUTH_CLIENT_SECRET_MAX).regex(noSpaces),
});

export type CreateWalletAppBody = z.infer<typeof createWalletAppBodySchema>;
export type UpdateWalletAppBody = z.infer<typeof updateWalletAppBodySchema>;

/** What a browser sends in `Origin`: scheme, host and port only (https, or http on localhost). */
export function originProblem(value: string): "invalid" | "insecure" | "notOrigin" | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "invalid";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "invalid";
  if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return "insecure";
  if (url.origin !== value) return "notOrigin";
  return null;
}
