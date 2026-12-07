/* api-client.ts: thin browser client for the same-origin developer API.
   Every endpoint returns the ApiEnvelope { data, code, status, message }; these
   helpers unwrap `data` and throw an Error (with the server message) on failure. */
async function request(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* empty / non-JSON body */ }
  if (!res.ok) {
    const msg = (json && json.message) || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.code = json && json.code;
    // The envelope's status string (`plan_limit`, `not_configured`...), for refusals a view acts on.
    err.apiStatus = json && json.status;
    throw err;
  }
  return json ? json.data : null;
}

/* API keys CRUD (see src/pages/api/api-keys).
   create body: { org, environment: 'dev'|'prod', permissions: string[] (>=1), role: 'user'|'admin' }
     (environment is injected from the dashboard's test/production switch, not chosen in the modal)
   create → { username, apiKey (secret, shown once), id, createdAt, updatedAt, permissions, role, environment }
   list   → [{ id, createdAt, updatedAt, permissions, role, environment }] (no secret) */
export const apiKeys = {
  list: (orgId) => request(orgId ? `/api/api-keys?org=${encodeURIComponent(orgId)}` : "/api/api-keys"),
  create: (body) => request("/api/api-keys", { method: "POST", body: JSON.stringify(body) }),
  remove: (id) => request(`/api/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" }),
  update: (id, body) => request(`/api/api-keys/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
};

/* Payment intents (Stellar SEP-7 links), proxied to the Cosmos Payments API,
   scoped to the signed-in user's consumer. `env` is 'dev' (testnet) or 'prod' (public).
   create body: { org, environment, kind: 'pay'|'tx', destination, amount?, assetCode?,
   assetIssuer?, source? (tx only), memo?, msg?, callback? }
   create/get → a PaymentIntent { id, kind, status, network, destination, amount, asset,
   memo, uri (SEP-7 deep link), qr (PNG data URL), xdr (tx only), createdAt, ... } */
export const paymentIntents = {
  list: (env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (query.org) qs.set("org", query.org);
    if (query.status) qs.set("status", query.status);
    if (query.chain) qs.set("chain", query.chain);
    if (query.createdFrom) qs.set("createdFrom", query.createdFrom);
    if (query.take) qs.set("take", String(query.take));
    if (query.skip) qs.set("skip", String(query.skip));
    return request(`/api/payment-intents?${qs.toString()}`);
  },
  create: (body) => request("/api/payment-intents", { method: "POST", body: JSON.stringify(body) }),
  get: (id, env) => request(`/api/payment-intents/${encodeURIComponent(id)}?env=${env || "dev"}`),
  update: (id, env, body) => request(`/api/payment-intents/${encodeURIComponent(id)}?env=${env || "dev"}`, { method: "PATCH", body: JSON.stringify(body) }),
  remove: (id, env) => request(`/api/payment-intents/${encodeURIComponent(id)}?env=${env || "dev"}`, { method: "DELETE" }),
  validate: (id, env, txHash) => request(`/api/payment-intents/${encodeURIComponent(id)}/validate?env=${env || "dev"}`, { method: "POST", body: JSON.stringify({ txHash }) }),
  /* The deposit addresses made for paying it from another network, newest first. */
  deposits: (id: string, env?: string) => request(`/api/payment-intents/${encodeURIComponent(id)}/deposits?env=${env || "dev"}`),
  /* How the main origins fare for its amount: the ones that cannot pay it, and why. */
  routeCheck: (id: string, env?: string) => request(`/api/payment-intents/${encodeURIComponent(id)}/route-check?env=${env || "dev"}`),
  payerEmails: (id: string, env?: string) => request(`/api/payment-intents/${encodeURIComponent(id)}/payer-emails?env=${env || "dev"}`),
};

/* Webhook endpoints, proxied to the Cosmos Payments API (per-user consumer).
   `env` is 'dev'|'prod'; mutations pass the active `org` so the platform can
   enforce the workspace's webhooks:* permission. create/rotate return the secret once. */
const qp = (env, org) => `?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`;

/* Wallet apps (Auth): the organization's apps that sign their own users in. Not per network:
   every call names the organization, whose membership the platform checks. */
const orgQ = (org) => `?org=${encodeURIComponent(org || "")}`;
export const walletApps = {
  list: (org) => request(`/api/wallet-apps${orgQ(org)}`),
  get: (id, org) => request(`/api/wallet-apps/${encodeURIComponent(id)}${orgQ(org)}`),
  create: (org, body) => request(`/api/wallet-apps${orgQ(org)}`, { method: "POST", body: JSON.stringify(body) }),
  update: (id, org, body) => request(`/api/wallet-apps/${encodeURIComponent(id)}${orgQ(org)}`, { method: "PATCH", body: JSON.stringify(body) }),
  remove: (id, org) => request(`/api/wallet-apps/${encodeURIComponent(id)}${orgQ(org)}`, { method: "DELETE" }),
  users: (id, org, query = {}) => {
    const s = new URLSearchParams({ org: org || "" });
    if (query.take) s.set("take", String(query.take));
    if (query.skip) s.set("skip", String(query.skip));
    return request(`/api/wallet-apps/${encodeURIComponent(id)}/users?${s}`);
  },
  /* A shared app's request to Cosmos Pay, again after a refusal. */
  requestReview: (id, org, request_) => request(`/api/wallet-apps/${encodeURIComponent(id)}/review${orgQ(org)}`, { method: "POST", body: JSON.stringify({ request: request_ }) }),
  keys: (id, org) => request(`/api/wallet-apps/${encodeURIComponent(id)}/keys${orgQ(org)}`),
  rotateKey: (id, org, revokePrevious = false) => request(`/api/wallet-apps/${encodeURIComponent(id)}/keys/rotate${orgQ(org)}`, { method: "POST", body: JSON.stringify({ revokePrevious }) }),
  /* The app's own Google or GitHub client. The secret is sent once and never read back. */
  saveOAuth: (id, org, method, body) => request(`/api/wallet-apps/${encodeURIComponent(id)}/oauth/${encodeURIComponent(method)}${orgQ(org)}`, { method: "PUT", body: JSON.stringify(body) }),
  removeOAuth: (id, org, method) => request(`/api/wallet-apps/${encodeURIComponent(id)}/oauth/${encodeURIComponent(method)}${orgQ(org)}`, { method: "DELETE" }),
};

export const webhooks = {
  list: (env) => request(`/api/webhooks?env=${env || "dev"}`),
  get: (id, env) => request(`/api/webhooks/${encodeURIComponent(id)}?env=${env || "dev"}`),
  create: (env, org, body) => request(`/api/webhooks${qp(env, org)}`, { method: "POST", body: JSON.stringify(body) }),
  update: (id, env, org, body) => request(`/api/webhooks/${encodeURIComponent(id)}${qp(env, org)}`, { method: "PATCH", body: JSON.stringify(body) }),
  remove: (id, env, org) => request(`/api/webhooks/${encodeURIComponent(id)}${qp(env, org)}`, { method: "DELETE" }),
  rotateSecret: (id, env, org) => request(`/api/webhooks/${encodeURIComponent(id)}/rotate-secret${qp(env, org)}`, { method: "POST" }),
  ping: (id, env, org) => request(`/api/webhooks/${encodeURIComponent(id)}/ping${qp(env, org)}`, { method: "POST" }),
  deliveries: (id, env, query = {}) => {
    const s = new URLSearchParams({ env: env || "dev" });
    if (query.status) s.set("status", query.status);
    if (query.take) s.set("take", String(query.take));
    return request(`/api/webhooks/${encodeURIComponent(id)}/deliveries?${s.toString()}`);
  },
  redeliver: (id, deliveryId, env, org) => request(`/api/webhooks/${encodeURIComponent(id)}/deliveries/${encodeURIComponent(deliveryId)}/redeliver${qp(env, org)}`, { method: "POST" }),
};

/* Products (catalog items / price links). list → { data, total }. */
export const products = {
  list: (env) => request(`/api/products?env=${env || "dev"}`),
  create: (env, org, body) => request(`/api/products${qp(env, org)}`, { method: "POST", body: JSON.stringify(body) }),
  update: (id, env, org, body) => request(`/api/products/${encodeURIComponent(id)}${qp(env, org)}`, { method: "PATCH", body: JSON.stringify(body) }),
  remove: (id, env, org) => request(`/api/products/${encodeURIComponent(id)}${qp(env, org)}`, { method: "DELETE" }),
};

/* Customers (merchant-managed, with derived stats). list → { data, total }. */
export const customers = {
  list: (env, page = {}) => request(`/api/customers?env=${env || "dev"}${page.take ? `&take=${page.take}` : ""}${page.skip ? `&skip=${page.skip}` : ""}`),
  create: (env, org, body) => request(`/api/customers${qp(env, org)}`, { method: "POST", body: JSON.stringify(body) }),
  update: (id, env, org, body) => request(`/api/customers/${encodeURIComponent(id)}${qp(env, org)}`, { method: "PATCH", body: JSON.stringify(body) }),
  remove: (id, env, org) => request(`/api/customers/${encodeURIComponent(id)}${qp(env, org)}`, { method: "DELETE" }),
  addWallet: (id, env, org, body) => request(`/api/customers/${encodeURIComponent(id)}/wallets${qp(env, org)}`, { method: "POST", body: JSON.stringify(body) }),
  removeWallet: (id, walletId, env, org) => request(`/api/customers/${encodeURIComponent(id)}/wallets/${encodeURIComponent(walletId)}${qp(env, org)}`, { method: "DELETE" }),
};

/* Read-only dashboard aggregates derived from payments + webhooks + request logs. */
export const metrics = {
  summary: (env) => request(`/api/cosmos/summary?env=${env || "dev"}`),
  /* The overview chart: payments grouped by day, week, month or year, with the window before. */
  series: (env, period = "day") => request(`/api/cosmos/series?env=${env || "dev"}&period=${encodeURIComponent(period)}`),
  balances: (env) => request(`/api/cosmos/balances?env=${env || "dev"}`),
  apiLogs: (env) => request(`/api/cosmos/logs?env=${env || "dev"}`),
  webhookLogs: (env) => request(`/api/cosmos/webhook-logs?env=${env || "dev"}`),
};

/* Client activity: what the wallet and this dashboard reported about themselves.
   Distinct from `metrics.apiLogs`, which only ever sees requests that REACHED the
   Payments API: everything a client did before (or instead of) a request is here. */
export const activity = {
  list: (env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    for (const k of ["source", "level", "category", "type", "network", "since", "until", "take", "skip"]) {
      if (query[k] !== undefined && query[k] !== null && query[k] !== "") qs.set(k, String(query[k]));
    }
    return request(`/api/activity?${qs.toString()}`);
  },
  summary: (env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (query.days) qs.set("days", String(query.days));
    if (query.source) qs.set("source", query.source);
    return request(`/api/activity/summary?${qs.toString()}`);
  },
};

/* Activity notifications: list is open to the user; create is owner/admin only (403 otherwise). */
export const notifications = {
  list: () => request("/api/notifications"),
  create: (body) => request("/api/notifications", { method: "POST", body: JSON.stringify(body) }),
  markRead: () => request("/api/notifications/read", { method: "POST", body: "{}" }),
};

/* Support tickets, customer side (own tickets). Each ticket has a subject + status. */
export const support = {
  tickets: () => request("/api/support/tickets"),
  unread: () => request("/api/support/unread"),
  create: (subject, body) => request("/api/support/tickets", { method: "POST", body: JSON.stringify({ subject, body }) }),
  ticket: (id) => request(`/api/support/tickets/${encodeURIComponent(id)}`),
  send: (id, body) => request(`/api/support/tickets/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ body }) }),
};

/* Support tickets, staff side (owner/admin/support). 403 for regular users. */
export const supportAdmin = {
  tickets: (status) => request(`/api/support/admin/tickets${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  ticket: (id) => request(`/api/support/tickets/${encodeURIComponent(id)}`),
  reply: (id, body) => request(`/api/support/tickets/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ body }) }),
  setStatus: (id, status) => request(`/api/support/tickets/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) }),
  setPriority: (id, priority) => request(`/api/support/tickets/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ priority }) }),
};

/* Account self-service: change own plan (mock billing) + update own profile
   (display name, bio, avatar). updateProfile body: { displayName?, bio?, avatarUrl? }
   where avatarUrl is a data URL to set, "" to clear. */
export const account = {
  setPlan: (plan) => request("/api/account/plan", { method: "PATCH", body: JSON.stringify({ plan }) }),
  updateProfile: (body) => request("/api/account/profile", { method: "PATCH", body: JSON.stringify(body) }),
};

/* Build a query string for the admin list endpoints. `consumer` filters by the owning
   consumer's local id (used by the cross-organization drill-down navigation). */
function adminQs(query = {}) {
  const qs = new URLSearchParams();
  if (query.network) qs.set("network", query.network);
  if (query.chain) qs.set("chain", query.chain);
  if (query.status) qs.set("status", query.status);
  if (query.consumer) qs.set("consumer", query.consumer);
  if (query.review) qs.set("review", query.review);
  if (query.take != null) qs.set("take", String(query.take));
  if (query.skip != null) qs.set("skip", String(query.skip));
  const s = qs.toString();
  return s ? `?${s}` : "";
}

/* Admin (platform owner/admin). 403 otherwise; the /api/admin proxy enforces it.
   - users/setUser: account role management.
   - the rest are read-only, cross-organization (global) views proxied to the Payments
     API's /v1/admin/* endpoints; each returns the upstream JSON directly. */
export const admin = {
  users: () => request("/api/admin/users"),
  setUser: (userId, patch) => request(`/api/admin/users/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  summary: (network) => request(`/api/admin/summary${network ? `?network=${encodeURIComponent(network)}` : ""}`),
  consumers: (query = {}) => request(`/api/admin/consumers${adminQs(query)}`),
  paymentIntents: (query = {}) => request(`/api/admin/payment-intents${adminQs(query)}`),
  swaps: (query = {}) => request(`/api/admin/swaps${adminQs(query)}`),
  // Solana (Jupiter) / Monad (Kuru Flow) swaps, and swaps between chains (NEAR Intents).
  chainSwaps: (query = {}) => request(`/api/admin/chain-swaps${adminQs(query)}`),
  crossChainSwaps: (query = {}) => request(`/api/admin/cross-chain-swaps${adminQs(query)}`),
  customers: (query = {}) => request(`/api/admin/customers${adminQs(query)}`),
  products: (query = {}) => request(`/api/admin/products${adminQs(query)}`),
  receivers: (query = {}) => request(`/api/admin/receivers${adminQs(query)}`),
  payins: (query = {}) => request(`/api/admin/payins${adminQs(query)}`),
  payouts: (query = {}) => request(`/api/admin/payouts${adminQs(query)}`),
  // Global enable/disable of any consumer's fiat receiver (no org/env; admin is global).
  setReceiverAccess: (id, disabled) => request(`/api/admin/receivers/${encodeURIComponent(id)}/access`, { method: "PATCH", body: JSON.stringify({ disabled }) }),
  // Global approve (pending_review → pending_user, emails the customer the terms link)
  // and activation (submits the tos_id) for any consumer's fiat receiver.
  // `expected_version` pins the approval to the dossier the reviewer had on screen:
  // the Payments API 409s when it changed since. Undefined is dropped by JSON.stringify,
  // which is the right fallback for a row read before that field existed.
  approveReceiver: (id, redirect_url, expected_version) => request(`/api/admin/receivers/${encodeURIComponent(id)}/approve`, { method: "POST", body: JSON.stringify({ redirect_url, expected_version }) }),
  enableReceiver: (id, tos_id) => request(`/api/admin/receivers/${encodeURIComponent(id)}/enable`, { method: "POST", body: JSON.stringify({ tos_id }) }),
  // Resend the KYC verification (terms-of-service) email for any consumer's pending_user receiver.
  resendReceiverTos: (id, redirect_url) => request(`/api/admin/receivers/${encodeURIComponent(id)}/tos`, { method: "POST", body: JSON.stringify({ redirect_url }) }),
  // Shared wallet apps waiting for, or past, Cosmos Pay's review. `expectedUpdatedAt` pins the
  // decision to the app the reviewer had on screen: the Payments API refuses it when the app
  // changed since.
  walletApps: (query = {}) => request(`/api/admin/wallet-apps${adminQs(query)}`),
  approveWalletApp: (id, expectedUpdatedAt) => request(`/api/admin/wallet-apps/${encodeURIComponent(id)}/approve`, { method: "POST", body: JSON.stringify({ expectedUpdatedAt }) }),
  rejectWalletApp: (id, note, expectedUpdatedAt) => request(`/api/admin/wallet-apps/${encodeURIComponent(id)}/reject`, { method: "POST", body: JSON.stringify({ note, expectedUpdatedAt }) }),
};

/* Invitations addressed to the signed-in user (shown in their own dashboard). */
export const invites = {
  mine: () => request("/api/invitations"),
  accept: (id) => request("/api/invitations/accept", { method: "POST", body: JSON.stringify({ id }) }),
};

/* Same-chain swaps, proxied to the Cosmos Payments API and scoped to the active
   organization. `env` is 'dev' (testnet) or 'prod' (public). `chain` picks the venue:
   omitted / 'stellar' is the Stellar DEX, 'solana' Jupiter, 'monad' Kuru Flow (the last
   two mainnet only). There is NO fee parameter: the commission is the org plan's rate,
   resolved server-side. The quote's `fee` is display-only.
   quote body: { org, environment, chain?, amount, sourceAssetCode?, sourceAssetIssuer?,
     destAssetCode, destAssetIssuer?, slippageBps? } → a quote.
   create body: quote fields + { source, destination?, memo? } → a Swap (Stellar) or a
     ChainSwap (Solana / Monad: `transaction` to sign, `approval` on Monad when needed).
   submit: { signedXdr } for Stellar, { signedTransaction } for Solana / Monad, { txHash } for a
     Monad swap a browser wallet already sent. */
export const swaps = {
  list: (org, env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (org) qs.set("org", org);
    if (query.chain) qs.set("chain", query.chain);
    if (query.status) qs.set("status", query.status);
    if (query.take) qs.set("take", String(query.take));
    if (query.skip) qs.set("skip", String(query.skip));
    return request(`/api/swaps?${qs.toString()}`);
  },
  get: (id, org, env) => request(`/api/swaps/${encodeURIComponent(id)}?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  quote: (body) => request("/api/swaps/quote", { method: "POST", body: JSON.stringify(body) }),
  create: (body) => request("/api/swaps", { method: "POST", body: JSON.stringify(body) }),
  /* `signed` is { signedXdr }, { signedTransaction } or { txHash }; a bare string is a Stellar XDR. */
  submit: (id, org, env, signed) => request(`/api/swaps/${encodeURIComponent(id)}/submit?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`, { method: "POST", body: JSON.stringify(typeof signed === "string" ? { signedXdr: signed } : signed) }),
};

/* Cross-chain swaps (Stellar ⇄ Solana ⇄ Monad, NEAR Intents), proxied to the Payments
   API. Mainnet only upstream: in test mode assets and quotes work, creating is refused. */
/* ZK payments (confidential, amount hidden on-chain; 0.18% commission). See src/pages/api/zk-payments. */
export const zkPayments = {
  config: (org, env) => request(`/api/zk-payments/config?env=${env || "dev"}&org=${encodeURIComponent(org)}`),
  list: (org, env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (org) qs.set("org", org);
    if (query.status) qs.set("status", query.status);
    if (query.take) qs.set("take", String(query.take));
    return request(`/api/zk-payments?${qs.toString()}`);
  },
  get: (id, org, env) => request(`/api/zk-payments/${encodeURIComponent(id)}?env=${env || "dev"}&org=${encodeURIComponent(org)}`),
  create: (body) => request("/api/zk-payments", { method: "POST", body: JSON.stringify(body) }),
};

export const crossChainSwaps = {
  assets: (org, env) => request(`/api/cross-chain-swaps/assets?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  list: (org, env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (org) qs.set("org", org);
    if (query.status) qs.set("status", query.status);
    if (query.take) qs.set("take", String(query.take));
    if (query.skip) qs.set("skip", String(query.skip));
    return request(`/api/cross-chain-swaps?${qs.toString()}`);
  },
  get: (id, org, env) => request(`/api/cross-chain-swaps/${encodeURIComponent(id)}?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  quote: (body) => request("/api/cross-chain-swaps/quote", { method: "POST", body: JSON.stringify(body) }),
  create: (body) => request("/api/cross-chain-swaps", { method: "POST", body: JSON.stringify(body) }),
  reportDeposit: (id, org, env, txHash) => request(`/api/cross-chain-swaps/${encodeURIComponent(id)}/deposit?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`, { method: "POST", body: JSON.stringify({ txHash }) }),
};

/* USDT0 out of Stellar through LayerZero's OFT (src/lib/usdt0.ts). Mainnet only. */
export const usdt0 = {
  routes: (org, env) => request(`/api/usdt0/routes?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  quote: (body) => request("/api/usdt0/quote", { method: "POST", body: JSON.stringify(body) }),
  create: (body) => request("/api/usdt0/transfers", { method: "POST", body: JSON.stringify(body) }),
  list: (org, env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (org) qs.set("org", org);
    if (query.status) qs.set("status", query.status);
    if (query.take) qs.set("take", String(query.take));
    if (query.skip) qs.set("skip", String(query.skip));
    return request(`/api/usdt0/transfers?${qs.toString()}`);
  },
  get: (id, org, env) => request(`/api/usdt0/transfers/${encodeURIComponent(id)}?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  submit: (id, org, env, body) => request(`/api/usdt0/transfers/${encodeURIComponent(id)}/submit?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`, { method: "POST", body: JSON.stringify(body) }),
};

/* Liquidity pools (Stellar AMM), proxied to the Cosmos Payments API and scoped
   to the active organization. Non-custodial like swaps: deposit/withdraw return an
   unsigned XDR + SEP-7 URI + QR to sign, then the signed XDR is submitted back.
   deposit body: { org, environment, source, assetACode?, assetAIssuer?, assetBCode?,
     assetBIssuer?, maxAmountA, maxAmountB?, slippageBps? } → a LiquidityOperation.
   withdraw body: { org, environment, source, poolId, shares, slippageBps? }.
   submit body: { signedXdr } → { submitted, status, txHash?, reason?, resultCodes?, operation }. */
export const liquidity = {
  pools: (org, env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (org) qs.set("org", org);
    for (const k of ["assetACode", "assetAIssuer", "assetBCode", "assetBIssuer", "account", "cursor"]) {
      if (query[k]) qs.set(k, query[k]);
    }
    if (query.limit) qs.set("limit", String(query.limit));
    return request(`/api/liquidity/pools?${qs.toString()}`);
  },
  pool: (id, org, env) => request(`/api/liquidity/pools/${encodeURIComponent(id)}?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  positions: (account, org, env) => request(`/api/liquidity/positions?env=${env || "dev"}&account=${encodeURIComponent(account)}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  deposit: (body) => request("/api/liquidity/deposit", { method: "POST", body: JSON.stringify(body) }),
  withdraw: (body) => request("/api/liquidity/withdraw", { method: "POST", body: JSON.stringify(body) }),
  operations: (org, env, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (org) qs.set("org", org);
    if (query.kind) qs.set("kind", query.kind);
    if (query.status) qs.set("status", query.status);
    if (query.take) qs.set("take", String(query.take));
    if (query.skip) qs.set("skip", String(query.skip));
    return request(`/api/liquidity/operations?${qs.toString()}`);
  },
  operation: (id, org, env) => request(`/api/liquidity/operations/${encodeURIComponent(id)}?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`),
  submit: (id, org, env, signedXdr) => request(`/api/liquidity/operations/${encodeURIComponent(id)}/submit?env=${env || "dev"}${org ? `&org=${encodeURIComponent(org)}` : ""}`, { method: "POST", body: JSON.stringify({ signedXdr }) }),
};

/* BlindPay onramp/offramp/KYC: generic same-origin proxies. Any sub-path is
   forwarded to the Payments API `/v1/<prefix>/<path>` with ?org=&env= and the
   response is the inner upstream JSON. Mutations require the payments:create
   permission (enforced server-side). Use the path-style helpers, e.g.
   kyc.get("receivers", env, org), kyc.post(`receivers/${id}/wallets`, env, org, body). */
function blindpayClient(prefix) {
  // `query`: the read's own parameters (the P2P ramps' token search: chainId, q, take, skip).
  const url = (path, env, org, query = {}) => {
    const qs = new URLSearchParams({ env: env || "dev" });
    if (org) qs.set("org", org);
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    return `/api/${prefix}/${path}?${qs.toString()}`;
  };
  return {
    get: (path, env, org, query = {}) => request(url(path, env, org, query)),
    post: (path, env, org, body) => request(url(path, env, org), { method: "POST", body: JSON.stringify(body || {}) }),
    patch: (path, env, org, body) => request(url(path, env, org), { method: "PATCH", body: JSON.stringify(body || {}) }),
    remove: (path, env, org) => request(url(path, env, org), { method: "DELETE" }),
  };
}
export const kyc = blindpayClient("kyc");
export const onramp = blindpayClient("onramp");
export const offramp = blindpayClient("offramp");

/* Organizations CRUD + members. */
export const organizations = {
  list: () => request("/api/organizations"),
  create: (name, extra) => request("/api/organizations", { method: "POST", body: JSON.stringify({ name, ...(extra || {}) }) }),
  rename: (id, name) => request(`/api/organizations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  remove: (id) => request(`/api/organizations/${encodeURIComponent(id)}`, { method: "DELETE" }),
  members: (id) => request(`/api/organizations/${encodeURIComponent(id)}/members`),
  removeMember: (id, userId) => request(`/api/organizations/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, { method: "DELETE" }),
  updateMember: (id, userId, patch) => request(`/api/organizations/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  // Members join by email invitation (magic link), never added directly.
  invitations: (id) => request(`/api/organizations/${encodeURIComponent(id)}/invitations`),
  invite: (id, email, role, permissions) => request(`/api/organizations/${encodeURIComponent(id)}/invitations`, { method: "POST", body: JSON.stringify({ email, role, permissions }) }),
  revokeInvite: (id, invId) => request(`/api/organizations/${encodeURIComponent(id)}/invitations/${encodeURIComponent(invId)}`, { method: "DELETE" }),
  // The wallets the organization receives payments in (Settings); connecting one carries its signed proof.
  wallets: (id) => request(`/api/organizations/${encodeURIComponent(id)}/wallets`),
  connectWallet: (id, body) => request(`/api/organizations/${encodeURIComponent(id)}/wallets`, { method: "POST", body: JSON.stringify(body) }),
  // A challenge to prove a wallet: the nonce and what the wallet signs (src/lib/org-wallets.ts).
  walletChallenge: (id, body) => request(`/api/organizations/${encodeURIComponent(id)}/wallets/challenge`, { method: "POST", body: JSON.stringify(body) }),
  renameWallet: (id, walletId, label) => request(`/api/organizations/${encodeURIComponent(id)}/wallets/${encodeURIComponent(walletId)}`, { method: "PATCH", body: JSON.stringify({ label }) }),
  removeWallet: (id, walletId) => request(`/api/organizations/${encodeURIComponent(id)}/wallets/${encodeURIComponent(walletId)}`, { method: "DELETE" }),
  // The Discord servers linked to the organization (Settings). Install answers { url } (Discord's
  // authorize address) for the browser to open; the link itself is made by the callback.
  discordLinks: (id) => request(`/api/organizations/${encodeURIComponent(id)}/discord`),
  discordInstall: (id, body) => request(`/api/organizations/${encodeURIComponent(id)}/discord/install`, { method: "POST", body: JSON.stringify(body) }),
  discordUnlink: (id, linkId) => request(`/api/organizations/${encodeURIComponent(id)}/discord/${encodeURIComponent(linkId)}`, { method: "DELETE" }),
};
