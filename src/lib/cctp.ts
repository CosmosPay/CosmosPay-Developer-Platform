/* USDC out of Stellar through the USDC bridge (Circle's CCTP V2 and its forwarding service): the
   holder signs one Soroban transaction, the router contract's `exec`, which pays the plan
   commission, approves exactly the burn and burns it with a forwarding hook; the bridge's relayer
   mints native USDC to the recipient on the destination and takes its fee out of the mint. The
   Payments API (/v1/cctp) quotes, builds and relays it and persists nothing: a transfer is
   followed by its Stellar transaction hash. Stellar mainnet only. Pure. */

/* USDC on Stellar mainnet: Circle's classic asset (its SAC is CCW67TSZ…MI75). */
export const USDC_STELLAR = { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" } as const;

/* One destination the bridge reaches from Stellar (GET /v1/cctp/routes). */
export interface CctpRoute {
  /** The platform's network id (src/lib/chains.ts). */
  chain: string;
  name: string;
  /** The network's domain in the bridge. */
  domain: number;
  /** Native USDC on that network: what is minted. */
  token: string;
  /** The address the destination takes. */
  recipient: "evm" | "solana";
}

/* How a transfer stands, burn to mint (GET /v1/cctp/transfers/{hash}). */
export type CctpStatus = "pending" | "attesting" | "forwarding" | "complete" | "failed";

export const CCTP_FINAL: readonly CctpStatus[] = ["complete", "failed"];

export const isUsdcOnStellar = (t: { chain: string; symbol: string; contract: string | null }) =>
  t.chain === "stellar" && t.symbol === USDC_STELLAR.code && t.contract === USDC_STELLAR.issuer;

/* A Solana wallet address: base58, 32 to 44 characters. */
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/* Whether `value` is an address the route's destination takes. The Payments API also checks an
   EVM address's EIP-55 checksum. */
export function cctpRecipientOk(route: Pick<CctpRoute, "recipient"> | null | undefined, value: string): boolean {
  const v = value.trim();
  if (!route) return false;
  return route.recipient === "solana" ? SOLANA_ADDRESS.test(v) : EVM_ADDRESS.test(v);
}

/* A Stellar transaction hash: 64 hex characters. */
export const isStellarTxHash = (v: string) => /^[0-9a-f]{64}$/i.test(v.trim());
