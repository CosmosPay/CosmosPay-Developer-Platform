/* The USDC yield vault on Stellar mainnet: a Soroban vault contract that lends the USDC it holds
   and mints shares for it (the shares are the vault's own token). The dashboard calls it straight
   from the browser (src/lib/soroban-browser.ts): `deposit` puts USDC in for shares, `withdraw`
   burns shares for USDC, each one transaction the account signs in its own wallet. Nothing is
   stored here or on the Payments API. Mainnet only. Pure: amounts as 7-decimal stroops. */

export const YIELD_VAULT = {
  /** The vault contract. */
  contract: "CAWM7NKSYG2ITJW2MYYJWJ5ULGCJLDB6MXZIWPL3VPRG5TDVLJ66IMWR",
  /** The asset it takes: USDC's Stellar Asset Contract (Circle's GA5ZSE…KZVN). */
  asset: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
  symbol: "USDC",
  /** Both USDC and the vault's shares carry 7 decimals. */
  decimals: 7,
} as const;

/* The Soroban RPC the browser reads and sends through (CORS open, the one the Payments API uses). */
export const MAINNET_RPC_URL = "https://soroban-rpc.mainnet.stellar.gateway.fm";

/* How far below the expected USDC a withdrawal may land before the vault refuses it. */
export const WITHDRAW_SLIPPAGE_BPS = 100;

const SCALE = 10n ** BigInt(YIELD_VAULT.decimals);

/* "12.5" → 125000000n; null for anything that is not a positive amount with at most 7 decimals. */
export function toStroops(amount: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!m) return null;
  const v = BigInt(m[1]) * SCALE + BigInt((m[2] ?? "").padEnd(7, "0") || "0");
  return v > 0n ? v : null;
}

/* 125000000n → "12.5". */
export function fromStroops(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const whole = a / SCALE;
  const frac = (a % SCALE).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/* What the vault holds and the shares it has minted. */
export interface VaultState {
  /** USDC managed: idle plus lent, in stroops. */
  totalAmount: bigint;
  /** Shares in circulation, in stroops. */
  totalSupply: bigint;
}

/* The USDC `shares` redeem for at the vault's current rate (rounded down). */
export function valueOfShares(shares: bigint, s: VaultState): bigint {
  if (shares <= 0n || s.totalSupply <= 0n) return 0n;
  return (shares * s.totalAmount) / s.totalSupply;
}

/* The shares that redeem `usdc`, rounded up so the account receives at least it, and never more
   than it holds. */
export function sharesForAmount(usdc: bigint, s: VaultState, held: bigint): bigint {
  if (usdc <= 0n || s.totalAmount <= 0n) return 0n;
  const shares = (usdc * s.totalSupply + s.totalAmount - 1n) / s.totalAmount;
  return shares > held ? held : shares;
}

/* The least USDC a withdrawal of `shares` should pay out: its value less the slippage. */
export function minimumOut(shares: bigint, s: VaultState, slippageBps = WITHDRAW_SLIPPAGE_BPS): bigint {
  return (valueOfShares(shares, s) * BigInt(10_000 - slippageBps)) / 10_000n;
}

/* One share's value in USDC, as a decimal string (1 before any share exists). */
export function sharePrice(s: VaultState): string {
  if (s.totalSupply <= 0n) return "1";
  return fromStroops((s.totalAmount * SCALE) / s.totalSupply);
}
