import axios from "axios";
import {
  APISIX_ADMIN_KEY,
  APISIX_ROUTE_ID,
  APISIX_URL,
  APISSIX_ROUTE_ID,
  COSMOS_API_CORS_ORIGINS,
  COSMOS_API_REWRITE,
  COSMOS_GATEWAY_SECRET,
} from "astro:env/server";
import { randomBytes, randomUUID } from "node:crypto";
import { forwardedKeyAuth, isMintableKeyRole, type ForwardedKeyRole } from "@/lib/api-key-role";
import { encodePermissionsLabel, parsePermissionsLabel } from "@/lib/api-key-labels";
import { orgSwapContext } from "@/lib/organizations";
import { prisma } from "@/lib/prisma";
import {
  corsOrigins,
  resolveApisixRouteId,
  rewriteLeavesPath,
  routeHost,
  upstreamNodes,
} from "@/lib/apisix-upstream";

/** The route id from the environment, under its current name or its old misspelling. */
export const apisixRouteId = (): string => resolveApisixRouteId(APISIX_ROUTE_ID, APISSIX_ROUTE_ID);
import {
  callbackRouteUris,
  entryPrefix,
  P2P_WEBHOOK_METHODS,
  PAYMENT_LINKS_CORS,
  PAYMENT_LINKS_METHODS,
  p2pWebhookRouteUris,
  paymentLinksRouteUris,
  PUBLIC_KEY_CORS,
  PUBLIC_KEY_METHODS,
  publicKeyRouteUris,
  TRANSFER_WEBHOOK_METHODS,
  transferWebhookRouteUris,
  WALLET_CORS,
  walletRouteUris,
  ZK_CHECKOUT_CORS,
  ZK_CHECKOUT_METHODS,
  zkCheckoutRouteUris,
} from "@/lib/apisix-keyless";

export {
  callbackRouteUris,
  p2pWebhookRouteUris,
  paymentLinksRouteUris,
  publicKeyRouteUris,
  transferWebhookRouteUris,
  walletRouteUris,
  zkCheckoutRouteUris,
} from "@/lib/apisix-keyless";

export const keyPrefix = 'cosmos_';

// The label's format and APISIX's 256-character limit live in src/lib/api-key-labels.ts
// (pure, tested); re-exported here for the routes that already import it from this module.
export { parsePermissionsLabel };

export type ApiKeyRole = 'admin' | 'user' | 'public';

/**
 * Normalizes a credential's `role` label.
 *
 * `public` names the SHARED key embedded in the open-source wallet: one
 * credential held by everyone, so the Payments service must be able to tell it
 * from an ordinary tenant's key and confine it to the routes that return no
 * per-consumer rows. It has to survive this parser AND the forwarder below: this
 * function used to collapse everything that was not `admin` into `user`, which
 * would have handed the public key an ordinary tenant's read access with nothing
 * in any build failing.
 *
 * Anything unrecognised is still `user`, which is the restrictive default for an
 * ordinary key.
 */
export function parseApiKeyRole(raw: unknown): ApiKeyRole {
  if (raw === 'admin') return 'admin';
  if (raw === 'public') return 'public';
  return 'user';
}

export function parseApiKeyEnv(raw: unknown): 'dev' | 'prod' {
  return raw === 'prod' ? 'prod' : 'dev';
}

export function parseLabelString(raw: unknown): string {
  return typeof raw === 'string' ? raw : '';
}

const apisix = axios.create({
  baseURL: APISIX_URL,
  headers: {
    'X-API-KEY': APISIX_ADMIN_KEY,
  },
});

type Environment = 'dev' | 'prod';

function parseRewriteRegex(): [string, string] {
  try {
    const parsed = JSON.parse(COSMOS_API_REWRITE);

    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string'
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    return ['^/cosmos-api/(.*)', '/$1'];
  }

  return ['^/cosmos-api/(.*)', '/$1'];
}

//Base router

export async function getRoute(routeId: string) {
  try {



    const response = await apisix.get(`/routes/${routeId}`);

    return response.data;
  } catch (error: any) {
    if (error.response?.status === 404) {
      return null;
    }

    return null;
  }
}

export async function routeExists(routeId: string): Promise<boolean> {
  const route = await getRoute(routeId);

  return route !== null;
}

/* -- The Cosmos API routes in APISIX --------------------------------------------
   Everything under COSMOS_API_ENTRY carries `key-auth`: an API key is the price of
   admission, which is right for every path the wallet or an integrator calls. Four kinds
   of path are the exception, and none by preference -- each is called by something that
   holds no key of ours and has no way to be handed one:

   1. OAUTH CALLBACKS. The user's BROWSER lands there after consenting at Google or GitHub.
      Behind key-auth that navigation is a 401 at the gateway: the handshake never
      completes, and the wallet polls a login that can never finish. Today there is one:
      the wallet's own sign-in (the Pollar bridge's left with the server's Pollar module).
      The community server declares it `@Public()` (the unguessable `state` is the
      credential, and the transition it drives is single-shot). The shared public-key read
      rides the same route.

   1b. THE PUBLIC PAYMENT-LINK READ (`/v1/payment-links/*`). The payer's browser reads it,
      from the hosted checkout AND from the embedded checkout on any merchant's site, so its
      CORS admits every origin (`*`, no credentials) -- which is why it is a route of its own
      rather than a third entry on the callback route, whose CORS is the wallet's list.

   2. THE STANDARDS. SEP-1 discovery (`/.well-known/stellar.toml`), SEP-10 web auth and
      SEP-30 recovery are called by any Stellar wallet, not only ours, and they authenticate
      with their OWN bearer token -- a SEP-10 JWT or a recovery identity token the community
      server minted. So this route forwards `Authorization` untouched, which is the one
      thing no other route here does.

   3. THE SAME STANDARDS ON A RECOVERY HOST. Each of the two recovery servers is a separate
      community-server deployment with its own database and keys, reached on its own host.
      When one is configured (COSMOS_RECOVERY_{A,B}_HOST + _UPSTREAM) it gets its own copy of
      route 2, bound to that host and pointed at that upstream.

   Each keyless route matches exact paths or narrow prefixes, never a prefix of the API, so
   nothing else loses its authentication alongside it; and each outranks the key-auth
   route, because APISIX resolves overlapping URIs by priority, highest first. No two keyless
   routes list the same URI (the paths and why each is keyless are in
   src/lib/apisix-keyless.ts), except a recovery route, which is bound to its own host. */

/* SEP-1 fixes discovery at the root of the host, OUTSIDE the gateway entry -- which is why
   the SEP routes check the rewrite pattern leaves it alone (sepRouteUris). */
export const STELLAR_TOML_PATH = '/.well-known/stellar.toml';

/* Route ids for the keyless siblings. Derived from the main one so a deployment needs no
   extra env var, and so the set is obvious in the APISIX admin listing. */
export function callbackRouteId(routeId: string): string {
  return `${routeId}-oauth-callbacks`;
}

export function paymentLinksRouteId(routeId: string): string {
  return `${routeId}-payment-links`;
}

export function walletRouteId(routeId: string): string {
  return `${routeId}-wallet`;
}

export function publicKeyRouteId(routeId: string): string {
  return `${routeId}-public-key`;
}

export function zkCheckoutRouteId(routeId: string): string {
  return `${routeId}-zk-checkout`;
}

export function p2pWebhookRouteId(routeId: string): string {
  return `${routeId}-p2p-webhooks`;
}

export function transferWebhookRouteId(routeId: string): string {
  return `${routeId}-transfer-webhooks`;
}

/* What the callback route was called while it only served Pollar. The sync still removes
   it where it lingers: it is a keyless route onto a path the server no longer serves. */
export function legacyCallbackRouteId(routeId: string): string {
  return `${routeId}-pollar-callback`;
}

export function sepRouteId(routeId: string): string {
  return `${routeId}-sep`;
}

export type RecoveryRole = 'a' | 'b';

export function recoveryRouteId(routeId: string, role: RecoveryRole): string {
  return `${routeId}-sep-recovery-${role}`;
}

/* The gateway URIs the standards are served on. Throws when the configured rewrite would
   touch the TOML's path: a route that sent discovery somewhere else is worse than no route,
   because SEP-10 clients read the resulting 404 as "no recovery server here" rather than as
   a misconfiguration. */
export function sepRouteUris(entry: string): string[] {
  const [pattern] = parseRewriteRegex();
  if (!rewriteLeavesPath(pattern, STELLAR_TOML_PATH)) {
    throw new Error(
      `COSMOS_API_REWRITE pattern ${JSON.stringify(pattern)} matches ${STELLAR_TOML_PATH}; anchor it to the gateway entry`,
    );
  }
  const prefix = entryPrefix(entry);
  return [STELLAR_TOML_PATH, `${prefix}/v1/sep10/*`, `${prefix}/v1/sep30/*`];
}

/* The consumer identity the gateway establishes and the upstream trusts. A client must
   never be able to supply any of these; where they get scrubbed depends on whether the
   route authenticates a key, and the long comment on `remove` below is why that
   distinction is load-bearing rather than tidy. Keep in step with the community server's
   ApisixContextMiddleware, which is the only thing that reads them. */
const CONSUMER_HEADERS = [
  'X-Consumer-Username',
  'X-Consumer-Permissions',
  'X-Consumer-Role',
  'X-Consumer-Env',
  'X-Consumer-Org',
  'X-Consumer-Plan',
  'X-Plan-Swap-Fee-Bps',
  'X-Consumer-Email',
];

interface RoutePluginOptions {
  /* key-auth AND the header normalizer that only exists to feed it. */
  keyAuth: boolean;
  /* APISIX's cors plugin: `listed` answers the origins in COSMOS_API_CORS_ORIGINS (with
     credentials), `any` answers `*` without credentials (the public payment-link read,
     PAYMENT_LINKS_CORS), `wallet` answers `*` without credentials with the wallet's headers (the
     wallet route, WALLET_CORS), `publicKey` answers `*` without credentials for the shared public
     key's read (PUBLIC_KEY_CORS), `false` leaves it off where the upstream answers CORS itself (the
     SEP routes): two Access-Control-Allow-Origin headers on one response make a browser refuse it. */
  cors: 'listed' | 'any' | 'zkCheckout' | 'wallet' | 'publicKey' | false;
  /* Leave `Authorization` for the upstream instead of stripping it. Only for routes whose
     upstream authenticates the caller by a bearer token of its own (SEP-10 / SEP-30) --
     on the key-auth route that header may BE the API key, and it must never travel on. */
  forwardAuthorization: boolean;
}

/* The plugin stack every Cosmos route shares, with the three differences above as options
   rather than as copies. Everything else (the rewrite, the gateway secret, the internal-
   header scrub, the access log) is identical, so the routes cannot drift into disagreeing
   about what reaches the upstream. */
function cosmosRoutePlugins(opts: RoutePluginOptions) {
  const [rewritePattern, rewriteTemplate] = parseRewriteRegex();

  return {
    ...(opts.cors === 'any' ? { cors: { ...PAYMENT_LINKS_CORS } } : {}),
    ...(opts.cors === 'zkCheckout' ? { cors: { ...ZK_CHECKOUT_CORS } } : {}),
    ...(opts.cors === 'wallet' ? { cors: { ...WALLET_CORS } } : {}),
    ...(opts.cors === 'publicKey' ? { cors: { ...PUBLIC_KEY_CORS } } : {}),

    ...(opts.cors === 'listed'
      ? {
          // CORS: let the wallet/site (cosmospay.lat) call the gateway from the browser.
          // Runs early (and auto-answers OPTIONS preflight before key-auth), so cross-origin
          // swap calls aren't blocked. Specific origins (not `*`) since credentials are allowed.
          cors: {
            ...corsOrigins(COSMOS_API_CORS_ORIGINS || 'https://cosmospay.lat,https://dev.cosmospay.lat,https://payments.cosmospay.lat'),
            allow_methods: 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
            // Idempotency-Key is read by the swap / liquidity / payout routes; a browser
            // cannot send a non-safelisted request header unless preflight allows it here.
            //
            // X-Cosmos-Trace-Id is the wallet's per-request correlation id (TRACE_HEADER in its
            // src/constants/telemetry.ts). It has to be listed for the same reason: omitted, the
            // PREFLIGHT fails and the browser never sends the request at all -- so adding a
            // trace id to the client would take out every call it was meant to help diagnose,
            // in the web and Tauri builds. The extension would keep working, because
            // host_permissions exempt it from CORS entirely, which is exactly the shape of bug
            // that ships: green where it is developed, dead everywhere else.
            //
            // X-Wallet-Session carries the sealed sign-in session to /v1/wallet/auth/finish and
            // the backup routes (the wallet's src/lib/cosmospay.ts), and X-Trace-Id rides on its
            // DeFindex calls (src/lib/defindex.ts). Same failure when missing: the sign-in dies
            // at /finish with a CORS error on cosmospay.lat/wallet and in Tauri.
            //
            // X-Record-Token is the read token the community server returns when the shared public
            // key creates a swap or a USDT0 transfer; the public swap pages send it to read, submit
            // or report that one record (src/lib/swap-api.ts). Missing here, they could create a
            // swap and never follow it.
            //
            // X-Cosmos-App names the wallet app a sign-in belongs to (the dashboard's Auth): an
            // app's pages send it on every /v1/wallet/auth call, and the community server checks
            // it against the app's allowed origins. Missing here, an app's sign-in never leaves
            // the browser.
            allow_headers:
              'Content-Type,Authorization,apikey,Idempotency-Key,X-Cosmos-Trace-Id,X-Wallet-Session,X-Trace-Id,X-Record-Token,X-Cosmos-App',
            // A browser hides every response header that is not safelisted, so without this
            // the throttling headers the API already sends are invisible to a web client: it
            // sees a 429 with no idea when to come back, and has to guess an interval against
            // a fixed-window limiter. The sign-in paths are where 429s are ORDINARY -- they
            // are capped per address -- so this is the difference between "retry in 47s" and
            // a retry storm.
            expose_headers: 'Retry-After,RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset',
            allow_credential: true,
            max_age: 86400,
          },
        }
      : {}),

    ...(opts.keyAuth
      ? {
          // Accept the API key in any of three forms and normalize it into the `apikey`
          // header that key-auth reads, BEFORE key-auth runs (phase: rewrite):
          //   - apikey: <key>
          //   - Authorization: <key>
          //   - Authorization: Bearer <key>
          // We only set `apikey` from Authorization when the client didn't already send an
          // `apikey` header, so an explicit apikey always wins. The Bearer prefix is stripped
          // case-insensitively. key-auth (hide_credentials) + proxy-rewrite then drop all of
          // these before the request reaches the upstream.
          'serverless-pre-function': {
            phase: 'rewrite',
            functions: [
              `
return function(conf, ctx)
  for _, h in ipairs({${CONSUMER_HEADERS.map((h) => `"${h}"`).join(', ')}}) do
    ngx.req.clear_header(h)
  end
  if ngx.var.http_apikey and ngx.var.http_apikey ~= "" then
    return
  end
  local auth = ngx.var.http_authorization
  if auth and auth ~= "" then
    local token = string.gsub(auth, "^[Bb][Ee][Aa][Rr][Ee][Rr]%s+", "")
    ngx.req.set_header("apikey", token)
  end
end
`,
            ],
          },

          // API-key auth, APISIX-native: key-auth reads the `apikey` header (fed above from
          // apikey / Authorization / Authorization: Bearer). After a match, the per-credential
          // serverless-pre-function (baked in createApiKey) forwards the key's scopes/role/env
          // downstream as X-Consumer-* headers.
          'key-auth': {
            hide_credentials: true,
          },
        }
      : {}),

    'proxy-rewrite': {
      regex_uri: [rewritePattern, rewriteTemplate],
      headers: {
        // Prove the request came through the gateway (the community server's
        // ApisixGuard always checks this). Only set when configured.
        ...(COSMOS_GATEWAY_SECRET
          ? { set: { 'X-Gateway-Secret': COSMOS_GATEWAY_SECRET } }
          : {}),
        remove: [
          /* The SEP routes keep it: there it carries the SEP-10 / identity JWT the upstream
             authenticates with, and no API key of ours is ever sent on those paths. */
          ...(opts.forwardAuthorization ? [] : ['Authorization']),
          'apikey',
          'X-API-KEY',
          /* Internal-only markers -- never trust a client-supplied copy. The dev platform
             sets these server-to-server, on calls that go straight to the Payments service
             rather than through here.

             X-Cosmos-Internal separates a call from this console -- which may read and
             act across every tenant -- from an API key, which may not. The Payments
             service verifies it as a MAC keyed by the gateway secret (lib/console-marker.ts),
             so a client copy is refused there even if this strip were missing; it stays
             here as defence in depth.
             X-Cosmos-Admin gates nothing and is kept because a stripped dead header costs
             nothing and a resurrected one would be client-settable again.
             X-Cosmos-Admin-Role labels the Payments audit trail with the console account's
             platform role, and X-Cosmos-Tos-Cooldown-Ms shortens the KYC email resend limit
             by that role -- neither may come from a client. */
          'X-Cosmos-Internal',
          'X-Cosmos-Admin',
          'X-Cosmos-Admin-Role',
          'X-Cosmos-Tos-Cooldown-Ms',
          /* The consumer identity, scrubbed HERE ONLY ON THE KEYLESS ROUTES.

             It must be scrubbed somewhere: without it a client could hand the upstream
             its own `X-Consumer-Role: admin`. But `proxy-rewrite` is the wrong place to
             do it on the key-auth route, and that mistake was a full outage. Phase order
             inside `rewrite` is by descending plugin priority --
             serverless-pre-function (10000), key-auth (2500), proxy-rewrite (1008) --
             so a `remove` listed here runs AFTER key-auth has injected the authentic
             `X-Consumer-Username`, and deletes it. The upstream then sees a request with
             a valid gateway secret and no consumer, which is exactly the community
             server's `no_authenticated_consumer` 401: every authenticated call through
             the gateway failed, on every key, until this was split.

             On the key-auth route the scrub therefore lives in that route's own
             serverless-pre-function (CONSUMER_HEADERS above), which runs BEFORE key-auth:
             a client copy is cleared, the authentic values are then written by key-auth
             and by the consumer forwarder, and a credential missing from the forwarder
             map arrives with no headers at all rather than with the client's. Fails
             closed either way.

             The keyless routes have no serverless-pre-function -- it is dropped along
             with key-auth, since it only exists to feed it -- and no key-auth step to
             re-inject anything, so removing them here is both correct and the only
             option left. */
          ...(opts.keyAuth ? [] : CONSUMER_HEADERS),
        ],
      },
    },

    'serverless-post-function': {
      phase: 'log',
      functions: [
        `
return function(conf, ctx)

  ngx.log(
    ngx.INFO,
    "[ROUTE]",
    ngx.var.uri,
    " STATUS=",
    ngx.status
  )

end
`,
      ],
    },
  };
}

/* Every route here balances across the same shape of upstream: `upstreamNodes` turns one
   `host:port` -- or a comma-separated list of replicas -- into equal-weight nodes. */
function roundRobin(upstreamHost: string) {
  const nodes = upstreamNodes(upstreamHost);
  if (Object.keys(nodes).length === 0) {
    throw new Error('empty upstream');
  }
  return { type: 'roundrobin', nodes };
}

/* Why a call to the APISIX admin API failed, in one short line fit for a log.
   The two failures that actually happen look nothing alike and need telling apart:
   the control plane being unreachable (APISIX/etcd not running, wrong APISIX_URL --
   an axios `code` like ECONNREFUSED and no response), versus APISIX rejecting the
   route definition (a status plus its own `error_msg`, e.g. a bad plugin schema or
   the wrong admin key). Without this the caller could only report "Failed", which
   says nothing about which of the two to go fix. */
export function apisixErrorReason(err: unknown): string {
  const e = err as { code?: string; message?: string; response?: { status?: number; data?: any } };
  const status = e?.response?.status;

  if (status) {
    const data = e.response?.data;
    const detail =
      (data && (data.error_msg || data.message)) ||
      (typeof data === 'string' ? data : null);
    return detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}`;
  }

  return e?.code ? `${e.code} (${APISIX_URL} unreachable)` : e?.message || 'unknown error';
}

/* PUT a route definition, reporting whether it was created or updated -- or, on
   failure, WHY (see apisixErrorReason). Still resolves rather than throwing: route
   sync is best-effort and must not take the request down with it. */
async function putRoute(routeId: string, route: Record<string, unknown>) {
  const exists = await routeExists(routeId);

  const response = await apisix.put(
    `/routes/${routeId}`,
    { id: routeId, ...route },
  ).catch((err: unknown) => ({ __error: apisixErrorReason(err) }) as const);

  if ('__error' in response) {
    return { error: response.__error } as const;
  }

  return {
    created: !exists,
    updated: exists,
    route: response.data,
  };
}

export async function createRoute(
  routeId: string,
  uri: string,
  upstreamHost: string,
) {
  return putRoute(routeId, {
    uri,
    // Explicit, because the keyless routes below outrank it: APISIX resolves
    // overlapping URIs by priority, highest first.
    priority: 0,
    plugins: cosmosRoutePlugins({ keyAuth: true, cors: 'listed', forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The wallet route (`/v1/wallet/*`): the main route's key-auth and plugins, with CORS for any
   origin and no credentials (WALLET_CORS says why that is safe there), so a wallet app's pages on
   its developer's own site can sign their users in. Priority 5: above the main route it narrows
   and below the callback route (10), whose `/v1/wallet/auth/oauth/callback/*` stays keyless.
   Every method, as on the main route. */
export async function createWalletRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(walletRouteId(routeId), {
    uris: walletRouteUris(entry),
    priority: 5,
    plugins: cosmosRoutePlugins({ keyAuth: true, cors: 'wallet', forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The keyless sibling for the OAuth callback -- the wallet sign-in's, as an `uris` array so
   another callback is one more entry rather than a route of its own -- plus the wallet apps' key
   sets. GET plus the preflight: anything that is not one of those still meets the
   authenticated route. */
export async function createCallbackRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(callbackRouteId(routeId), {
    uris: callbackRouteUris(entry),
    priority: 10,
    methods: ['GET', 'OPTIONS'],
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: 'listed', forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The keyless route for the shared public key (`GET /v1/public-key`, one exact URI), with CORS
   for ANY origin (PUBLIC_KEY_CORS says why that is safe there): wallet apps' sign-in pages read it
   from their developers' own sites. GET plus the preflight.

   Priority 15, above the callback route's 10: an APISIX that still holds the callback route as an
   earlier release defined it (with this path in its `uris`, until that route's sync succeeds)
   would otherwise match the same URI at the same priority. Synced BEFORE the callback route drops
   the path, so the read is never left to the key-auth route in between. */
export async function createPublicKeyRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(publicKeyRouteId(routeId), {
    uris: publicKeyRouteUris(entry),
    priority: 15,
    methods: PUBLIC_KEY_METHODS,
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: 'publicKey', forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The keyless route for the public payment-link read, with CORS for ANY origin (see
   PAYMENT_LINKS_CORS for why that is safe here and nowhere else). GET plus the preflight; a
   write under the prefix still meets the key-auth route.

   Priority 15, above the callback route's 10: an APISIX that still holds the callback route
   as an earlier release defined it (with this prefix in its `uris`, until that route's sync
   succeeds) would otherwise match the same URI at the same priority, and which of the two
   answers would be APISIX's choice. Synced BEFORE the callback route drops the prefix, so
   the read is never left to the key-auth route in between. */
export async function createPaymentLinksRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(paymentLinksRouteId(routeId), {
    uris: paymentLinksRouteUris(entry),
    priority: 15,
    methods: PAYMENT_LINKS_METHODS,
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: 'any', forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The keyless route of the ZK checkout (`/v1/zk-checkout/*`): the payer's read of one ZK payment
   and the confirm call, CORS for any origin (ZK_CHECKOUT_CORS). Nothing under the prefix needs
   a consumer; the authenticated ZK routes live under `/v1/zk-payments` on the key-auth route. */
export async function createZkCheckoutRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(zkCheckoutRouteId(routeId), {
    uris: zkCheckoutRouteUris(entry),
    priority: 15,
    methods: ZK_CHECKOUT_METHODS,
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: 'zkCheckout', forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The keyless route of the P2P marketplace's order webhook (`POST /v1/onramp/p2p/webhooks`, one
   exact URI: P2P_WEBHOOK_PATH says why it is keyless and why nothing else under /v1/onramp is).
   Server to server, so no cors plugin; the body and the marketplace's signature headers reach the
   upstream untouched, which verifies them. Priority 15, above the key-auth route it would
   otherwise fall to (a 401 for a caller that has no key of ours). */
export async function createP2pWebhookRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(p2pWebhookRouteId(routeId), {
    uris: p2pWebhookRouteUris(entry),
    priority: 15,
    methods: P2P_WEBHOOK_METHODS,
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: false, forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The keyless route of the bank-transfer provider's webhook (`POST /v1/onramp/transfer/webhooks`,
   one exact URI: TRANSFER_WEBHOOK_PATH says why it is keyless and why nothing else under
   /v1/onramp is). Built as the marketplace's webhook route above: server to server, so no cors
   plugin; the body and the provider's signature header reach the upstream untouched, which
   verifies them. Priority 15, above the key-auth route it would otherwise fall to. */
export async function createTransferWebhookRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(transferWebhookRouteId(routeId), {
    uris: transferWebhookRouteUris(entry),
    priority: 15,
    methods: TRANSFER_WEBHOOK_METHODS,
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: false, forwardAuthorization: false }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The keyless route for SEP-1/10/30 on the main host. No cors plugin (the community server
   answers CORS itself with `*` for these prefixes, src/recovery/sep-cors.ts over there) and
   `Authorization` forwarded, because the SEP tokens ARE the authentication here. OPTIONS is
   listed so the preflight reaches the upstream that answers it. */
const SEP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'];

export async function createSepRoute(
  routeId: string,
  entry: string,
  upstreamHost: string,
) {
  return putRoute(sepRouteId(routeId), {
    uris: sepRouteUris(entry),
    priority: 10,
    methods: SEP_METHODS,
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: false, forwardAuthorization: true }),
    upstream: roundRobin(upstreamHost),
  });
}

/* The same route for one recovery server, bound to its own host and its own deployment.
   Outranks the unbound SEP route: both match a request on that host, and the host-bound one
   is the one that names the right database -- a recovery server answering for the other's
   accounts would be one server holding both shares. */
export async function createRecoveryRoute(
  routeId: string,
  role: RecoveryRole,
  entry: string,
  host: string,
  upstreamHost: string,
) {
  return putRoute(recoveryRouteId(routeId, role), {
    uris: sepRouteUris(entry),
    host: routeHost(host),
    priority: 20,
    methods: SEP_METHODS,
    plugins: cosmosRoutePlugins({ keyAuth: false, cors: false, forwardAuthorization: true }),
    upstream: roundRobin(upstreamHost),
  });
}

export async function deleteRoute(routeId: string) {
  try {
    const response = await apisix.delete(
      `/routes/${routeId}`,
    );

    return response.data;
  } catch (error: any) {
    if (error.response?.status === 404) {
      return null;
    }

    return null;
  }
}

export async function getRoutes() {
  const response = await apisix.get('/routes').catch(err => {
    return null;
  });

  if (!response) {
    return null;
  }


  return response.data;
}

//Api keys routes

function generateApiKey(
  environment: Environment,
): string {
  const token = randomBytes(32).toString('hex');

  return `${environment === 'dev'
    ? 'dv'
    : 'prod'
    }_${token}`;
}


type ForwardEntry = {
  p: string;
  // Never `admin`: see forwardedKeyAuth (src/lib/api-key-role.ts).
  r: ForwardedKeyRole;
  e: Environment;
  // Organization the key belongs to, the org's plan, and the plan's swap commission
  // (basis points). Baked from each credential's `org` label + the owner's plan so the
  // Payments API enforces the swap fee per organization; the client can never set or
  // undercut it (the forwarder overwrites these headers on every request).
  o?: string;
  pl?: string;
  f?: number;
  // The verified email of the account that owns the key, forwarded as X-Consumer-Email for
  // any server check that binds a result to the account behind the key. Empty (forwarded
  // as "") when the account has no verified email, which fails such a check closed.
  em?: string;
};

/* The account's verified email as the forwarder bakes it, or "" when there is none (the
   synthetic public and bootstrap consumers have no user row) or when it is not a plain
   lowercase address. The map is embedded in a Lua long string, so only a value that cannot
   break out of it is admitted; anything else forwards as "no email" rather than as text
   nobody checked. */
async function accountEmail(userId: string): Promise<string> {
  const user = await prisma.user
    .findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } })
    .catch(() => null);
  const email = user?.emailVerified ? user.email.trim().toLowerCase() : '';
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+$/.test(email) ? email : '';
}

/* A CONSUMER-level APISIX plugin that forwards each API key's authorization context to
   the upstream, so the community server's PermissionsGuard can enforce `resource:action`
   scopes and pick the Stellar network from the env.

   Why consumer-level (and not per-credential): APISIX credentials only accept auth
   plugins (key-auth/basic-auth/hmac-auth/jwt-auth), so a serverless-pre-function on a
   credential is rejected and never runs. The forwarder therefore lives on the user's
   consumer, where it IS executed for credential-authenticated requests, and switches on
   `ctx.consumer.credential_id` (the key that authenticated) to emit that key's values.
   The map is rebuilt by syncConsumerForwarder() whenever the user's keys change.
   Runs in the `access` phase, after key-auth, before the upstream request. */
function consumerForwardingPlugin(map: Record<string, ForwardEntry>) {
  // Embedded as a Lua long string with a `==` level so JSON quotes/brackets don't need
  // escaping; map values are sanitized in syncConsumerForwarder so they can't contain `]==]`.
  const mapJson = JSON.stringify(map ?? {});
  return {
    phase: 'access',
    functions: [
      `
return function(conf, ctx)
  local cjson = require("cjson.safe")
  local map = cjson.decode([==[${mapJson}]==]) or {}
  local cid = ctx.consumer and ctx.consumer.credential_id
  local entry = cid and map[cid]
  if entry then
    ngx.req.set_header("X-Consumer-Permissions", entry.p or "[]")
    ngx.req.set_header("X-Consumer-Role", entry.r or "user")
    ngx.req.set_header("X-Consumer-Env", entry.e or "dev")
    -- Always set (never append) the org/plan/fee headers so a client-supplied copy is
    -- overwritten; the swap commission is the org plan's rate, enforced server-side.
    ngx.req.set_header("X-Consumer-Org", entry.o or "")
    ngx.req.set_header("X-Consumer-Plan", entry.pl or "")
    ngx.req.set_header("X-Plan-Swap-Fee-Bps", (entry.f ~= nil) and tostring(entry.f) or "")
    -- Always set, like the org headers: the Payments service may bind a result to it, so
    -- a client-supplied copy must never survive.
    ngx.req.set_header("X-Consumer-Email", entry.em or "")
  end
end
`,
    ],
  };
}

export async function createConsumer(
  userId: string
) {

  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;

  // Idempotent: never overwrite an existing consumer; it carries the forwarder plugin
  // (syncConsumerForwarder). A blind PUT here would wipe that plugin on every list call.
  const existing = await apisix.get(`/consumers/${username}`).then((r) => r.data).catch(() => null);
  if (existing) {
    return { username };
  }

  const response = await apisix.put(
    `/consumers`,
    {
      username,
    },
  ).catch(err => {
    return null;
  });

  if (!response) {
    return null;
  }

  return {
    username
  };

}

/* Rebuilds the consumer-level forwarder so it reflects the user's CURRENT set of keys.
   Reads every credential's labels (permissions/role/env) and bakes a
   credential_id → context map into a single consumer plugin. APISIX versions the
   per-credential consumer cache by `credential.modifiedIndex .. consumer.modifiedIndex`,
   so updating the consumer here invalidates that cache and the new values take effect on
   the next request, including for credentials created earlier. Best-effort: failures are
   logged but never block the create/update/delete that triggered the sync. */
export async function syncConsumerForwarder(userId: string) {
  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;

  const credentials = await listUserApiKeys(userId).catch(() => []);

  // Sorted by id so the baked map (and thus the function body) is deterministic; the
  // idempotency check below relies on a stable string for unchanged key sets.
  const sorted = (Array.isArray(credentials) ? credentials : [])
    .slice()
    .sort((a, b) => {
      const ai = a?.value?.id ?? '';
      const bi = b?.value?.id ?? '';
      return ai < bi ? -1 : ai > bi ? 1 : 0;
    });

  // Resolve each org's plan + swap fee once (a user's keys often share an org).
  const orgCtxCache = new Map<string, { plan: string; swapFeeBps: number }>();
  const orgCtx = async (orgId: string) => {
    if (!orgCtxCache.has(orgId)) {
      orgCtxCache.set(
        orgId,
        await orgSwapContext(orgId).catch(() => ({ plan: '', swapFeeBps: 0 })),
      );
    }
    return orgCtxCache.get(orgId)!;
  };

  // One account, one email: the same value goes into every credential's entry.
  const email = await accountEmail(username.slice(keyPrefix.length));

  const map: Record<string, ForwardEntry> = {};
  for (const credential of sorted) {
    const id = credential?.value?.id;
    if (!id) continue;
    const labels = credential.value.labels ?? {};
    // Restrict scopes to a Lua-safe charset so the baked map can never break out of the
    // `[==[ ... ]==]` long string (scopes are `resource:action`, well within this set).
    // The role and scopes come from forwardedKeyAuth, which never answers `admin`: a key
    // labelled `admin` before that rule keeps every scope of its own organization and
    // loses the platform's privileges (no scope checks, KYC sign-off, the kill-switch).
    const auth = forwardedKeyAuth(
      labels.role,
      parsePermissionsLabel(labels.permissions).filter((scope) =>
        /^[A-Za-z0-9:_.\-]+$/.test(scope),
      ),
    );
    // The key's org (Lua-safe: cuid). When present, bake in the org plan's swap fee so
    // the Payments API charges the right commission for every swap on this key.
    const org =
      typeof labels.org === 'string' && /^[A-Za-z0-9:_.\-]+$/.test(labels.org)
        ? labels.org
        : '';
    const ctx = org ? await orgCtx(org) : null;
    map[id] = {
      p: JSON.stringify(auth.permissions),
      r: auth.role,
      e: parseApiKeyEnv(labels.env),
      o: org,
      pl: ctx?.plan ?? '',
      f: ctx ? ctx.swapFeeBps : undefined,
      em: email,
    };
  }

  const desired = consumerForwardingPlugin(map);

  // Idempotent: skip the write when the forwarder already matches. This keeps list calls
  // (which sync to self-heal pre-existing keys) cheap and avoids needless consumer
  // revisions that would churn APISIX's per-credential cache.
  const existing = await apisix
    .get(`/consumers/${username}`)
    .then((r) => r.data?.value)
    .catch(() => null);
  const existingFn = existing?.plugins?.['serverless-pre-function']?.functions?.[0];
  if (existing && existingFn === desired.functions[0]) {
    return { username };
  }

  const response = await apisix.put(
    `/consumers`,
    {
      username,
      plugins: {
        'serverless-pre-function': desired,
      },
    },
  ).catch((err) => {
    console.warn('[apisix] failed to sync consumer forwarder', err?.response?.data ?? err?.message);
    return null;
  });

  return response ? { username } : null;
}

/* Re-bakes every platform consumer's forwarder, so a change to a plan's rate (or to any
   other baked value) reaches keys minted before it. syncConsumerForwarder only runs when a
   user's own keys change or are listed, which leaves everyone else on the old rate.

   Only consumers whose plugins are exactly the forwarder are touched: the sync PUTs the
   consumer with that one plugin, so a legacy consumer still carrying an inline key-auth
   would lose its key. `cosmos_wallet_*` consumers belong to the community server, which
   bakes its own entries. Idempotent (unchanged consumers are skipped) and best-effort. */
export async function syncAllConsumerForwarders() {
  const consumers = (await listApiKeys().catch(() => null)) ?? [];
  let synced = 0;
  let skipped = 0;
  for (const item of consumers) {
    const value = item?.value ?? {};
    const username: string = value.username ?? '';
    const plugins = Object.keys(value.plugins ?? {});
    const forwarderOnly = plugins.length === 1 && plugins[0] === 'serverless-pre-function';
    if (!username.startsWith(keyPrefix) || username.startsWith(`${keyPrefix}wallet_`) || !forwarderOnly) {
      skipped++;
      continue;
    }
    if (await syncConsumerForwarder(username).catch(() => null)) synced++;
  }
  return { synced, skipped };
}

export async function createApiKey(
  userId: string,
  environment: Environment,
  permissions: string[],
  // `user` for every dashboard key, `public` for the shared wallet key. Never `admin`.
  role: ForwardedKeyRole,
  name?: string,
  description?: string,
  orgId?: string,
) {
  if (!isMintableKeyRole(role)) {
    throw new Error(`Refusing to mint an API key with role ${JSON.stringify(role)}`);
  }

  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;
  const randomId = keyPrefix + randomUUID();

  const apiKey =
    generateApiKey(environment);

  // permissions/role/org go in labels (constrained: no spaces, <=64 chars); the free-text
  // name/description use APISIX's native `name`/`desc` fields, omitted when empty.
  // `org` scopes the key to an organization so listings can be filtered per workspace.
  const base: Record<string, unknown> = {
    plugins: {
      'key-auth': {
        key: apiKey,
      },
    },
    labels: {
      permissions: encodePermissionsLabel(permissions),
      role: role,
      env: environment,
      ...(orgId ? { org: orgId } : {}),
    },
  };
  if (name && name.trim()) base.name = name.trim();
  if (description && description.trim()) base.desc = description.trim();

  // The credential only holds key-auth + labels. Scope/role/env forwarding is done by a
  // consumer-level plugin (APISIX credentials reject non-auth plugins) refreshed below.
  const url = `/consumers/${username}/credentials/${randomId}`;
  // APISIX's refusal says why (a label over its limit, a schema error): log it, or the
  // dashboard's only trace is a bare 500.
  const response = await apisix.put(url, base).catch((err: unknown) => {
    console.error(`[apisix] Failed to write API key credential: ${apisixErrorReason(err)}`);
    return null;
  });

  if (!response) {
    return null;
  }

  // Rebuild the consumer forwarder so this new key forwards its scopes/role/env downstream.
  await syncConsumerForwarder(userId).catch(() => null);

  return {
    username,
    apiKey,
    id: randomId,
    createdAt: response.data.value.create_time,
    updatedAt: response.data.value.update_time,
    permissions: parsePermissionsLabel(response.data.value.labels?.permissions),
    role: parseApiKeyRole(response.data.value.labels?.role),
    environment: parseApiKeyEnv(response.data.value.labels?.env),
    name: parseLabelString(response.data.value.name),
    description: parseLabelString(response.data.value.desc),
    org: parseLabelString(response.data.value.labels?.org),
  };

}

export async function getApiKey(
  apiKeyId: string,
  userId: string,
) {
  try {
    const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;

    const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;

    const response = await apisix.get(
      `/consumers/${username}/credentials/${key}`,
    );

    return response.data;
  } catch (error: any) {
    if (error.response?.status === 404) {
      return null;
    }

    return null;
  }
}

/* Whether a credential is still at the gateway, telling "gone" (404) apart from "could not ask":
   a revocation is only confirmed by the former, so a caller that must not leave a live key behind
   fails closed on "unknown". */
export async function apiKeyPresence(apiKeyId: string, userId: string): Promise<"present" | "absent" | "unknown"> {
  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;
  const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;
  try {
    await apisix.get(`/consumers/${username}/credentials/${key}`);
    return "present";
  } catch (error: any) {
    return error?.response?.status === 404 ? "absent" : "unknown";
  }
}

export async function apiKeyExists(
  apiKeyId: string,
  userId: string,
): Promise<boolean> {

  const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;

  const apikey = await getApiKey(key, userId);

  return apikey !== null;
}

export async function listApiKeys() {
  const response = await apisix.get(
    '/consumers',
  ).catch(err => {
    return null;
  });

  if (!response) {
    return null;
  }


  return response.data.list ?? [];
}

export async function listUserApiKeys(
  userId: string,
) {
  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;


  const response = await apisix.get(
    `/consumers/${username}/credentials`,
  ).catch(err => {
    return null;
  });


  if (!response) {
    return [];
  }


  const consumers =
    response.data.list ?? [];

  return consumers
}

/* listUserApiKeys for a decision that must fail closed (revoking a member's keys): the same
   list, an empty one when the person has no consumer (404), and null when the gateway could not
   be read, where listUserApiKeys answers an empty list for both. */
export async function listUserApiKeysOrNull(
  userId: string,
): Promise<Array<{ value?: { id?: string; labels?: { org?: unknown } } }> | null> {
  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;
  try {
    const response = await apisix.get(`/consumers/${username}/credentials`);
    const list = response.data?.list;
    return Array.isArray(list) ? list : [];
  } catch (error: any) {
    return error?.response?.status === 404 ? [] : null;
  }
}

export async function getUserApiKey(
  userId: string,
  apiKeyId: string,
) {

  const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;

  const apiKey =
    await getApiKey(key, userId);

  if (!apiKey) {
    return null;
  }

  return apiKey;
}

export async function deleteApiKey(
  apiKeyId: string,
  userId: string,
) {
  try {
    const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;
    const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;

    const response = await apisix.delete(
      `/consumers/${username}/credentials/${key}`,
    ).catch(err => {
      return null;
    });

    if (!response) {
      return null;
    }

    // Drop the revoked key from the consumer forwarder map.
    await syncConsumerForwarder(userId).catch(() => null);

    return {
      success: true,
    };
  } catch (error: any) {
    if (error.response?.status === 404) {
      return null
    }

    return null;
  }
}

/* Replace a credential's scopes in place: the secret, the role, the environment, the org,
   the name and the description stay. For a key whose value others hold and that cannot be
   rotated without breaking them (the shared public key compiled into every wallet), this is
   how a newly added scope reaches it. The forwarder bakes credential -> scopes into one
   plugin, so it is rebuilt here, or the new scopes would not reach the Payments service.
   False when the credential is missing or APISIX refused the write. */
export async function setApiKeyPermissions(
  apiKeyId: string,
  userId: string,
  permissions: string[],
): Promise<boolean> {
  const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;
  const apiKey = await getApiKey(apiKeyId, userId).catch(() => null);
  if (!apiKey) return false;

  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;
  const body: Record<string, unknown> = {
    plugins: apiKey.value.plugins ?? {},
    labels: { ...(apiKey.value.labels ?? {}), permissions: encodePermissionsLabel(permissions) },
  };
  if (apiKey.value.name) body.name = apiKey.value.name;
  if (apiKey.value.desc) body.desc = apiKey.value.desc;

  const response = await apisix.put(`/consumers/${username}/credentials/${key}`, body).catch(() => null);
  if (!response) return false;

  await syncConsumerForwarder(userId).catch(() => null);
  return true;
}

/* Swap a credential's secret, keeping its identity. `permissions` is optional and
   exists for one case: a wallet-provisioned account whose keys were minted before a
   scope existed. Rotation is the only lever those users have -- the
   dashboard refuses them additional keys -- so re-applying the current scope set here
   is what lets an existing account reach a newly added surface instead of being stuck
   with a key that can never be granted it. Absent, the labels are kept verbatim. */
export async function rotateApiKey(
  apiKeyId: string,
  userId: string,
  environment: Environment,
  permissions?: string[],
) {
  const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;

  const apiKey =
    await getApiKey(apiKeyId, userId).catch(err => {
      return null;
    });

  if (!apiKey) {
    return null;
  }

  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;

  const newApiKey =
    generateApiKey(environment);

  const response = await apisix.put(
    `/consumers/${username}/credentials/${key}`,
    {
      // Keep the downstream-forwarding plugin (and any others); only swap the key.
      plugins: {
        ...(apiKey.value.plugins ?? {}),
        'key-auth': {
          key: newApiKey,
        },
      },
      labels: permissions
        ? { ...(apiKey.value.labels ?? {}), permissions: encodePermissionsLabel(permissions) }
        : apiKey.value.labels,
    },
  );

  if (!response) {
    return null;
  }

  // The consumer forwarder bakes credential_id -> scopes into a single plugin, so a
  // label change here is invisible downstream until it is rebuilt: the key would work
  // and its new scopes would not. Only needed when the labels actually moved.
  if (permissions) {
    await syncConsumerForwarder(userId).catch(() => null);
  }

  return {
    apiKeyId,
    apiKey: newApiKey,
    username,
    createdAt: response.data.value.create_time,
    updatedAt: response.data.value.update_time,
    permissions: parsePermissionsLabel(response.data.value.labels?.permissions),
    role: parseApiKeyRole(response.data.value.labels?.role),
    environment: parseApiKeyEnv(response.data.value.labels?.env),
    name: parseLabelString(response.data.value.name),
    description: parseLabelString(response.data.value.desc),
  };
}

export async function countUserApiKeys(
  userId: string,
) {
  const keys =
    await listUserApiKeys(userId);

  return keys.length;
}

/* Edits a key's scopes and its name/description. Its role is not editable: an edited key
   is `user`, so editing a legacy `admin` key leaves it with the scopes it is given. */
export async function updateApiKey(
  apiKeyId: string,
  userId: string,
  permissions: string[],
  name?: string,
  description?: string,
) {
  const role: ForwardedKeyRole = 'user';
  const key = apiKeyId.includes(keyPrefix) ? apiKeyId : `${keyPrefix}${apiKeyId}`;
  const username = userId.includes(keyPrefix) ? userId : `${keyPrefix}${userId}`;

  const existing = await getApiKey(apiKeyId, userId);

  if (!existing?.value?.plugins) {
    return null;
  }

  // Preserve existing name/description (native fields) when not explicitly provided.
  const nextName = (name !== undefined ? name : parseLabelString(existing.value.name)).trim();
  const nextDescription = (description !== undefined ? description : parseLabelString(existing.value.desc)).trim();

  // Preserve the key's environment + organization (set at creation). Scope/role forwarding
  // lives on the consumer (see syncConsumerForwarder), not on the credential.
  const existingEnv: Environment = existing.value.labels?.env === 'prod' ? 'prod' : 'dev';
  const existingOrg = existing.value.labels?.org;

  const payload: Record<string, unknown> = {
    plugins: {
      ...(existing.value.plugins ?? {}),
    },
    labels: {
      permissions: encodePermissionsLabel(permissions),
      role: role,
      env: existingEnv,
      ...(existingOrg ? { org: existingOrg } : {}),
    },
  };
  if (nextName) payload.name = nextName;
  if (nextDescription) payload.desc = nextDescription;

  const response = await apisix.put(
    `/consumers/${username}/credentials/${key}`,
    payload,
  ).catch(err => {
    return null;
  });

  if (!response) {
    return null;
  }

  // Refresh the consumer forwarder so the new scopes/role take effect immediately.
  await syncConsumerForwarder(userId).catch(() => null);

  return {
    apiKeyId,
    permissions,
    role,
    environment: existingEnv,
    name: nextName,
    description: nextDescription,
    createdAt: response.data.value.create_time,
    updatedAt: response.data.value.update_time,
  };
}