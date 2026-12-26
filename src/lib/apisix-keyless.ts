/* apisix-keyless.ts is the pure half of the keyless APISIX routes (src/utils/apisix.ts): which
   gateway URIs each one serves, and the CORS the public payment-link read answers with.

   Kept apart from the admin calls for the same reason as apisix-upstream.ts: these are the
   decisions that fail silently in production (a URI two routes both match, a CORS header a
   browser refuses), and none of them needs `astro:env` or a network to be checked:
   tests/unit/apisixKeyless.test.ts reaches them directly. */

/* Where the community server serves the callback, relative to the gateway entry:
   `/v1/wallet/auth/oauth/callback/{provider}`, the redirect URI registered with each
   provider (WALLET_AUTH_PUBLIC_BASE_URL over there). The trailing `*` in the URI covers the
   segment it appends. */
export const WALLET_AUTH_CALLBACK_PATH = '/v1/wallet/auth/oauth/callback/';

/* Where the community server serves the shared public key to a wallet with no account
   (`GET /v1/public-key`, `@Public()` over there). Keyless by definition: the caller holds no
   key yet. It is read from BROWSERS on any site: the Cosmos Pay Wallet, and every wallet app's
   sign-in page on its developer's own domain (docs/content/docs/auth/sign-in.mdx tells them to
   read it there), so it has a route of its own with CORS for any origin (PUBLIC_KEY_CORS). It
   used to ride the callback route, whose CORS lists only Cosmos Pay's origins, and every
   developer's page failed at its first call. An exact path, so nothing under it loses its
   authentication. It used to be served from this platform (the old `/api/public-key`), which
   put the platform in front of every anonymous wallet. */
export const PUBLIC_KEY_PATH = '/v1/public-key';

/* The gateway URI of the public-key read: one exact path. */
export function publicKeyRouteUris(entry: string): string[] {
  return [`${entryPrefix(entry)}${PUBLIC_KEY_PATH}`];
}

export const PUBLIC_KEY_METHODS = ['GET', 'OPTIONS'];

/* The cors plugin of the public-key route: ANY origin, without credentials.

   `*` is safe here for reasons that must all stay true:
     - it is keyless: no cookie, API key or session is read, and the proxy-rewrite strips
       `Authorization` / `apikey` / the consumer headers anyway;
     - `allow_credential` is false, so a browser never attaches cookies and APISIX can answer
       the literal `*`; no client reads it with `credentials: "include"` (the wallet's
       src/lib/publicKey.ts is a plain fetch);
     - what it answers is public on purpose: the key every copy of the wallet carries, which a
       page then sends in plain sight, and which the community server limits to the routes
       marked `x-cosmos-public-key`.

   Exactly one party writes these headers: the community server sets no CORS on this path. */
export const PUBLIC_KEY_CORS = {
  allow_origins: '*',
  allow_methods: PUBLIC_KEY_METHODS.join(','),
  allow_headers: 'Accept,Content-Type',
  expose_headers: 'Retry-After,RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset',
  allow_credential: false,
  max_age: 86400,
} as const;

/* Where the community server serves each wallet app's own key set, the keys that sign that
   app's identity tokens (`GET /v1/wallet-apps/jwks/{appId}`, `@Public()` over there; every app
   has keys of its own, so there is one key set per app). A developer's backend fetches it with
   no key, as it would any issuer's, to verify the token its signed-in user sends. Same shape as
   the public-key read (GET, consumer headers scrubbed), so it rides the callback route too; the
   trailing `*` in the URI covers the app id. Nothing else lives under this prefix, and
   everything else under `/v1/wallet-apps` keeps its authentication. */
export const WALLET_APPS_JWKS_PATH = '/v1/wallet-apps/jwks/';

/* Where the community server serves the payer's view of one payment link
   (`GET /v1/payment-links/{id}`, `@Public()` over there). Read from the payer's BROWSER, with
   no key, by the hosted checkout on payments.cosmospay.lat AND by the embedded checkout
   (`<cosmos-pay-checkout>`, public/embed/cosmos-pay.js) on any merchant's site: the server
   budgets that read per client address, so it cannot be proxied through one server. That
   second caller is why it has a route of its own: its CORS must admit every origin, which the
   wallet routes' list must not. The prefix holds no route that needs a consumer, and one
   added later still fails closed at the server's guard. */
export const PAYMENT_LINKS_PATH = '/v1/payment-links/';

/* `/cosmos-api/*` -> `/cosmos-api`. The entry is a wildcard URI; the sibling routes
   build their own paths under the same prefix. */
export function entryPrefix(entry: string): string {
  return entry.trim().replace(/["']/g, '').replace(/\/+\*?$/, '');
}

/* The gateway URIs the callback route is served on -- the wallet sign-in's callback and its
   appended segment, and the wallet apps' key sets. NOT the payment-link read nor the public-key
   read: each has its own route (paymentLinksRouteUris, publicKeyRouteUris) for its CORS, and two
   routes matching one URI would leave the answer to their priorities. */
export function callbackRouteUris(entry: string): string[] {
  const prefix = entryPrefix(entry);
  return [`${prefix}${WALLET_AUTH_CALLBACK_PATH}*`, `${prefix}${WALLET_APPS_JWKS_PATH}*`];
}

/* Where the community server serves the wallet sign-in and its backups (`/v1/wallet/*`). Not
   keyless: every call still carries the shared public key or the account's own. It has a route
   of its own for its CORS only. The Cosmos Pay Wallet calls it from Cosmos's origins, and every
   wallet app (the dashboard's Auth) calls it from its developer's own pages, which no list here
   can know: the community server checks each app call's `Origin` against that app's
   `allowedOrigins` itself, and refuses any other page (`403 wallet_app_origin_not_allowed`). */
export const WALLET_PATH = '/v1/wallet/';

/* The gateway URI of the wallet route. The trailing slash in WALLET_PATH keeps
   `/v1/wallet-apps/*` (the registry, which takes an organization's key and keeps the listed
   CORS) out of it. */
export function walletRouteUris(entry: string): string[] {
  return [`${entryPrefix(entry)}${WALLET_PATH}*`];
}

/* The cors plugin of the wallet route: ANY origin, without credentials, as the community
   server's README asks of the gateway for wallet apps.

   `*` is safe here for these reasons, which must all stay true:
     - nothing under `/v1/wallet` authenticates by cookie: the API key and the sealed session
       travel in headers (`apikey`, `X-Wallet-Session`) that a page must already hold to send,
       so a page can read only what it could already ask for (the server is reachable without a
       browser anyway);
     - `allow_credential` is false, so a browser never attaches cookies and APISIX can answer
       the literal `*`; no wallet calls it with `credentials: "include"`;
     - an app's calls are checked against its allowed origins on the server, by `Origin` and
       `X-Cosmos-App` together.

   The headers are the main route's: the wallet's own (`X-Wallet-Session`, its trace ids, the
   key) and `X-Cosmos-App`, which names the app a sign-in belongs to. Without `X-Cosmos-App`
   in the preflight an app's sign-in never leaves the browser. */
export const WALLET_CORS = {
  allow_origins: '*',
  allow_methods: 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  allow_headers: 'Content-Type,Authorization,apikey,Idempotency-Key,X-Cosmos-Trace-Id,X-Wallet-Session,X-Trace-Id,X-Cosmos-App',
  expose_headers: 'Retry-After,RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset',
  allow_credential: false,
  max_age: 86400,
} as const;

/* The gateway URI of the public payment-link read. */
export function paymentLinksRouteUris(entry: string): string[] {
  return [`${entryPrefix(entry)}${PAYMENT_LINKS_PATH}*`];
}

/* The read, its preflight, and POST for `/{id}/transaction`: a Stellar link with a merchant fee
   has the gateway build its payer's envelope (both payments, the link's memo) from the account
   the payer names. That call is keyless and budgeted per address like the read, stores nothing
   and answers only what anyone holding the link could build. Anything else under the prefix
   still meets the key-auth route. */
export const PAYMENT_LINKS_METHODS = ['GET', 'POST', 'OPTIONS'];

/* The cors plugin of the payment-link route: ANY origin, because a merchant's own site reads
   the link (the embedded checkout) and there is no list of merchants to keep here.

   `*` is safe on this route in a way it would not be on the others, for three reasons that
   must all stay true:
     - it is keyless: no cookie, API key or session is read, and the proxy-rewrite strips
       `Authorization` / `apikey` / the consumer headers anyway;
     - `allow_credential` is false, so a browser never attaches cookies to the request and
       APISIX can answer the literal `*` (it refuses `*` together with credentials);
     - what it answers is the payer's view of one link, which anyone holding the id may read
       (that is what a payment link is for).

   Exactly one party writes these headers: the community server sets no CORS on
   `/v1/payment-links/*` (its sepCors covers only the SEP prefixes). If it ever does, this
   plugin must go, as on the SEP route: two `Access-Control-Allow-Origin` headers make a
   browser refuse the response.

   `Retry-After` and the RateLimit-* headers are exposed so a 429 tells the page when to come
   back (fetchPaymentLink reads `Retry-After`).

   `X-Payer-Session` is the payer's own session in the direct flow of a charge in local money
   (`/v1/payment-links/fiat/{id}/direct/*`, src/lib/payments/p2p-direct.ts): an opaque token the
   server sealed for that one charge, not a credential of ours, so it rides this keyless route like
   the body does. A browser sends a header outside the safelist only when the preflight allows it,
   so without it here every call after the login fails with a CORS error. */
/* The ZK checkout (payments.cosmospay.lat/zk/{id}): the payer's browser reads one ZK payment
   (`GET /v1/zk-checkout/{id}`) and reports the two confidential transfers that pay it
   (`POST /v1/zk-checkout/{id}/confirm`), both `@Public()` and budgeted per client address on the
   community server, so they cannot go through one server either. Its own prefix, because nothing
   under it needs a consumer: every authenticated ZK route stays under `/v1/zk-payments`, which a
   keyless prefix route would otherwise swallow. The confirm call proves nothing by itself: the
   server checks both transactions on-chain before it marks a payment paid. */
export const ZK_CHECKOUT_PATH = '/v1/zk-checkout/';

/* The gateway URI of the ZK checkout's public read and confirm. */
export function zkCheckoutRouteUris(entry: string): string[] {
  return [`${entryPrefix(entry)}${ZK_CHECKOUT_PATH}*`];
}

export const ZK_CHECKOUT_METHODS = ['GET', 'POST', 'OPTIONS'];

/* Any origin, no credentials, for the same reasons as PAYMENT_LINKS_CORS: keyless, nothing
   secret in the answer (the payer's view of one ZK payment), and the confirm POST carries only
   transaction hashes the chain already made public. Content-Type is allowed for the JSON body. */
export const ZK_CHECKOUT_CORS = {
  allow_origins: '*',
  allow_methods: ZK_CHECKOUT_METHODS.join(','),
  allow_headers: 'Accept,Content-Type',
  expose_headers: 'Retry-After,RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset',
  allow_credential: false,
  max_age: 86400,
} as const;

/* The P2P marketplace's order webhook (`POST /v1/onramp/p2p/webhooks`, `@Public()` on the
   community server, its `eldorado` plugin): the marketplace calls it server to server when an
   order changes status, and a completed purchase marks the charge in local money it paid as paid
   (the payer page at payments.cosmospay.lat/fiat/{id} waits on that). The caller holds no API key
   of ours; what authenticates it is its own signature, which the server checks against the raw
   body (`x-webhook-hash` = SHA-256 of the body, `x-webhook-signature` = RSA over that hash, the
   marketplace's published keys), so the route must pass the body and those headers untouched,
   which the shared plugin stack does (it strips only our own credentials and markers).

   Exactly this path and this method: every other route under `/v1/onramp` (sessions, quotes,
   payment requests) belongs to a consumer and stays on the key-auth route, so the URI is exact,
   never a prefix. No CORS plugin: no browser calls it, and a preflight has nothing to reach. */
export const P2P_WEBHOOK_PATH = '/v1/onramp/p2p/webhooks';

/* The gateway URI of the marketplace's webhook: one exact path. */
export function p2pWebhookRouteUris(entry: string): string[] {
  return [`${entryPrefix(entry)}${P2P_WEBHOOK_PATH}`];
}

export const P2P_WEBHOOK_METHODS = ['POST'];

/* The bank-transfer provider's webhook (`POST /v1/onramp/transfer/webhooks`, `@Public()` on the
   community server): the provider calls it server to server when a deposit reaches a seller's
   account and when the conversion it starts completes, and that marks the charge in local money
   processing, then paid (the payer page at payments.cosmospay.lat/fiat/{id} waits on both). The
   caller holds no API key of ours; what authenticates it is its own signature, an HMAC-SHA256 of
   the raw body with a secret only the server and the provider hold, sent in a header, so the route
   must pass the body and that header untouched, which the shared plugin stack does (it strips only
   our own credentials and markers).

   Exactly this path and this method, like the marketplace's webhook: every other route under
   `/v1/onramp` (the seller's transfer account, sessions, quotes, payment requests) belongs to a
   consumer and stays on the key-auth route, so the URI is exact, never a prefix. No CORS plugin:
   no browser calls it. */
export const TRANSFER_WEBHOOK_PATH = '/v1/onramp/transfer/webhooks';

/* The gateway URI of the bank-transfer webhook: one exact path. */
export function transferWebhookRouteUris(entry: string): string[] {
  return [`${entryPrefix(entry)}${TRANSFER_WEBHOOK_PATH}`];
}

export const TRANSFER_WEBHOOK_METHODS = ['POST'];

export const PAYMENT_LINKS_CORS = {
  allow_origins: '*',
  allow_methods: PAYMENT_LINKS_METHODS.join(','),
  allow_headers: 'Accept,Accept-Language,Content-Type,X-Payer-Session',
  expose_headers: 'Retry-After,RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset',
  allow_credential: false,
  max_age: 86400,
} as const;
