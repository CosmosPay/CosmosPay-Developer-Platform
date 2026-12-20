/* What the swap widget and the swap screens call, in two flavours with the same bodies (the
   Payments API's):
   - orgSwapApi: an organization's, in an environment, through the platform's proxies under /api
     (its owner's plan's commission, its members' permissions): the dashboard's on its own origin,
     and the public swap pages' for a signed-in visitor (`platform`, the platform's origin, called
     with the session cookie: src/lib/payments-session.ts lists what the payments domain may call).
   - publicSwapApi: the public swap pages', straight to the gateway from the visitor's browser with
     the shared public key (GET /v1/public-key, keyless), so no account is needed. Its commission is
     the public consumer's plan, and the server confines the key to building, submitting and reading
     a swap by its id, never listing anyone's. Every visitor shares that key, so a record it creates
     comes back with a `publicToken`; only the visitor holding it can read, submit or report that
     record (`X-Record-Token`), and the token lives in this page's memory, never in the URL. Mainnet.
   Routes: "dex" a chain's own market (/v1/swaps), "near" NEAR Intents (/v1/cross-chain-swaps),
   "usdt0" LayerZero's OFT out of Stellar (/v1/usdt0), "cctp" the USDC bridge out of Stellar
   (/v1/cctp, the dashboard's only: the public pages list no route for it). Records: "same",
   "cross", "usdt0", and "cctp", which the Payments API does not store: its screen holds the built
   transfer and reads its status by the Stellar transaction hash. */
import type { NearAsset } from "@/lib/swap-catalog";
import type { Usdt0Route } from "@/lib/usdt0";
import type { CctpRoute } from "@/lib/cctp";

export type SwapRouteKind = "dex" | "near" | "usdt0" | "cctp";
export type SwapRecordKind = "same" | "cross" | "usdt0" | "cctp";
type Body = Record<string, unknown>;

export interface SwapApi {
  assets(): Promise<NearAsset[]>;
  usdt0Routes(): Promise<Usdt0Route[]>;
  /** The USDC bridge's destinations; none where the caller cannot use it. */
  cctpRoutes(): Promise<CctpRoute[]>;
  /** Relays a signed USDC bridge transaction with the submit token its create answered. */
  cctpSubmit(xdr: string, submitToken: string): Promise<any>;
  /** A USDC bridge transfer's status, by its Stellar transaction hash. */
  cctpStatus(hash: string): Promise<any>;
  quote(kind: SwapRouteKind, body: Body): Promise<any>;
  create(kind: SwapRouteKind, body: Body): Promise<any>;
  get(kind: SwapRecordKind, id: string): Promise<any>;
  submit(kind: "same" | "usdt0", id: string, body: Record<string, string>): Promise<any>;
  reportDeposit(id: string, txHash: string): Promise<any>;
}

const asList = (res: unknown): NearAsset[] => {
  const r = res as { data?: unknown } | unknown[] | null;
  const list = Array.isArray(r) ? r : Array.isArray((r as { data?: unknown })?.data) ? (r as { data: unknown[] }).data : [];
  return list as NearAsset[];
};
const routesOf = (res: unknown) => ((res as { routes?: Usdt0Route[] } | null)?.routes ?? []);
const cctpRoutesOf = (res: unknown) => {
  const r = res as { available?: boolean; routes?: CctpRoute[] } | null;
  return r && r.available && Array.isArray(r.routes) ? r.routes : [];
};
/* The path of each route kind under a base ("/api" or "/v1"). */
const QUOTE_PATH: Record<SwapRouteKind, string> = { near: "cross-chain-swaps/quote", usdt0: "usdt0/quote", cctp: "cctp/quote", dex: "swaps/quote" };
const CREATE_PATH: Record<SwapRouteKind, string> = { near: "cross-chain-swaps", usdt0: "usdt0/transfers", cctp: "cctp/transfers", dex: "swaps" };

/* An error from the platform's envelope ({ data, code, status, message }): its message, and the
   HTTP status and code for the screens that tell them apart. */
export class OrgSwapError extends Error {
  readonly status: number;
  readonly code: unknown;
  constructor(message: string, status: number, code: unknown) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function orgSwapApi(orgId: string, env: string, platform = ""): SwapApi {
  const base = platform.replace(/\/+$/, "");
  const scoped = (body: Body) => ({ org: orgId, environment: env, ...body });
  // Reads name the environment and the organization in the query, as the routes read them.
  const q = `?env=${encodeURIComponent(env || "dev")}&org=${encodeURIComponent(orgId)}`;
  const call = async (path: string, body?: Body) => {
    const r = await fetch(`${base}${path}`, {
      method: body ? "POST" : "GET",
      // Another origin sends the session cookie only when asked; a GET without a body sends no
      // Content-Type, so it needs no preflight.
      credentials: base ? "include" : "same-origin",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new OrgSwapError(j?.message || `Request failed (${r.status})`, r.status, j?.code);
    return j ? j.data : null;
  };
  const record = (kind: SwapRecordKind) => (kind === "cross" ? "cross-chain-swaps" : kind === "usdt0" ? "usdt0/transfers" : kind === "cctp" ? "cctp/transfers" : "swaps");
  const id = (v: string) => encodeURIComponent(v);
  return {
    assets: () => call(`/api/cross-chain-swaps/assets${q}`).then(asList),
    usdt0Routes: () => call(`/api/usdt0/routes${q}`).then(routesOf),
    cctpRoutes: () => call(`/api/cctp/routes${q}`).then(cctpRoutesOf),
    cctpSubmit: (xdr, submitToken) => call("/api/cctp/transfers/submit", scoped({ xdr, submitToken })),
    cctpStatus: (hash) => call(`/api/cctp/transfers/${id(hash)}${q}`),
    quote: (kind, body) => call(`/api/${QUOTE_PATH[kind]}`, scoped(body)),
    create: (kind, body) => call(`/api/${CREATE_PATH[kind]}`, scoped(body)),
    get: (kind, rid) => call(`/api/${record(kind)}/${id(rid)}${q}`),
    // A bare string is a Stellar transaction, as the dashboard's signer hands it over.
    submit: (kind, rid, body) => call(`/api/${record(kind)}/${id(rid)}/submit${q}`, typeof body === "string" ? { signedXdr: body } : body),
    reportDeposit: (rid, txHash) => call(`/api/cross-chain-swaps/${id(rid)}/deposit${q}`, { txHash }),
  };
}

export class PublicSwapError extends Error {
  readonly status: number;
  readonly code: unknown;
  constructor(message: string, status: number, code?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/* A Monad hash the node does not know yet: the Payments API recorded nothing and asks to retry
   in a few seconds (`transaction_not_found`). The dashboard's proxy keeps the message, not the
   code, so both are read. */
export function isRetryLater(err: unknown): boolean {
  const e = err as { status?: unknown; code?: unknown; message?: unknown } | null;
  if (!e || e.status !== 400) return false;
  return e.code === "transaction_not_found" || (typeof e.message === "string" && /retry in a few seconds/i.test(e.message));
}

export function publicSwapApi(apiBase: string, env: "prod" | "dev" = "prod"): SwapApi {
  const base = apiBase.replace(/\/+$/, "");
  let key: Promise<string> | null = null;
  // The shared public key, fetched once per page; a failure is retried on the next call.
  const publicKey = () =>
    (key ??= fetch(`${base}/v1/public-key?env=${env}`, { headers: { accept: "application/json" }, cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        const k = (j?.data ?? j)?.apiKey;
        if (!r.ok || typeof k !== "string" || !k) throw new PublicSwapError(j?.message || "The public key is unavailable", r.status);
        return k;
      })
      .catch((e) => { key = null; throw e; }));
  // Each record's read token, from its create response.
  const tokens = new Map<string, string>();
  const call = async (path: string, init: { method?: string; body?: string; record?: string } = {}) => {
    const k = await publicKey();
    const token = init.record ? tokens.get(init.record) : undefined;
    const r = await fetch(`${base}${path}`, {
      method: init.method ?? "GET",
      body: init.body,
      headers: {
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
        authorization: `Bearer ${k}`,
        ...(token ? { "x-record-token": token } : {}),
      },
      cache: "no-store",
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new PublicSwapError(j?.message || `Request failed (${r.status})`, r.status, j?.code);
    return j && typeof j === "object" && "data" in j ? j.data : j;
  };
  const post = (path: string, body: Body, record?: string) => call(path, { method: "POST", body: JSON.stringify(body), record });
  // A created record's token is kept for its later calls and not handed to the screens.
  const keep = (rec: any) => {
    if (rec && typeof rec.id === "string" && typeof rec.publicToken === "string") {
      tokens.set(rec.id, rec.publicToken);
      const { publicToken: _token, ...rest } = rec;
      return rest;
    }
    return rec;
  };
  const record = (kind: SwapRecordKind) => (kind === "cross" ? "cross-chain-swaps" : kind === "usdt0" ? "usdt0/transfers" : "swaps");
  return {
    assets: () => call("/v1/cross-chain-swaps/assets").then(asList),
    usdt0Routes: () => call("/v1/usdt0/routes").then(routesOf),
    // The USDC bridge is the dashboard's: the public pages offer no route to it.
    cctpRoutes: () => Promise.resolve([]),
    cctpSubmit: () => Promise.reject(new PublicSwapError("The USDC bridge is not offered here", 404)),
    cctpStatus: () => Promise.reject(new PublicSwapError("The USDC bridge is not offered here", 404)),
    quote: (kind, body) => post(`/v1/${QUOTE_PATH[kind]}`, body),
    create: (kind, body) => post(`/v1/${CREATE_PATH[kind]}`, body).then(keep),
    get: (kind, id) => call(`/v1/${record(kind)}/${encodeURIComponent(id)}`, { record: id }),
    submit: (kind, id, body) => post(`/v1/${record(kind)}/${encodeURIComponent(id)}/submit`, body, id),
    reportDeposit: (id, txHash) => post(`/v1/cross-chain-swaps/${encodeURIComponent(id)}/deposit`, { txHash }, id),
  };
}
