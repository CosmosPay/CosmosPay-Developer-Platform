/* apisix-route.ts -- keep the Cosmos API routes in APISIX pointing at the current
   COSMOS_API_URL. Both the APISIX gateway and the Cosmos API address change often (dev
   tunnels, redeploys), so we (re)create the routes once each time the app process starts.

   Several routes are synced, not one. The main one carries key-auth and serves the whole
   API; the wallet route narrows it to `/v1/wallet/*` with CORS for any origin (wallet apps
   call it from their developers' own sites); the others are keyless, each for callers that hold no API key of ours: the OAuth
   callback a browser lands on (the wallet sign-in's), the shared public key's read (any site's
   sign-in page, CORS for any origin), the public payment-link read (hosted
   and embedded checkouts, CORS for any origin), the P2P marketplace's order webhook and the
   bank-transfer provider's webhook (server to server, each signed by its sender), the SEP-1/10/30
   standards any Stellar wallet calls, and -- when configured -- the same standards on each
   recovery server's own host. See the header over the route section in utils/apisix.ts:
   without the callback route no sign-in can finish a single handshake, without the
   payment-link route no checkout can read its link, and without the SEP route no wallet can
   discover or reach account recovery.

   COSMOS_API_URL (and each recovery upstream) may be a comma-separated list of `host:port`
   replicas; APISIX balances across them round-robin. */
import {
  apisixErrorReason,
  callbackRouteId,
  callbackRouteUris,
  createCallbackRoute,
  createPaymentLinksRoute,
  createPublicKeyRoute,
  createZkCheckoutRoute,
  createP2pWebhookRoute,
  createRecoveryRoute,
  createRoute,
  createSepRoute,
  deleteRoute,
  legacyCallbackRouteId,
  paymentLinksRouteId,
  paymentLinksRouteUris,
  publicKeyRouteId,
  publicKeyRouteUris,
  zkCheckoutRouteId,
  zkCheckoutRouteUris,
  p2pWebhookRouteId,
  p2pWebhookRouteUris,
  createTransferWebhookRoute,
  transferWebhookRouteId,
  transferWebhookRouteUris,
  createWalletRoute,
  walletRouteId,
  walletRouteUris,
  recoveryRouteId,
  routeExists,
  sepRouteId,
  sepRouteUris,
  apisixRouteId,
  syncAllConsumerForwarders,
  type RecoveryRole,
} from "@/utils/apisix";
import {
  COSMOS_API_ENTRY,
  COSMOS_API_URL,
  COSMOS_RECOVERY_A_HOST,
  COSMOS_RECOVERY_A_UPSTREAM,
  COSMOS_RECOVERY_B_HOST,
  COSMOS_RECOVERY_B_UPSTREAM,
} from "astro:env/server";

type SyncResult = { created: boolean } | { error: string };

/* Run one route sync, turning a throw (an empty upstream, a rewrite that would touch the
   TOML) into the same `{ error }` shape a rejected PUT has, so every route logs one way. */
async function attempt(fn: () => Promise<SyncResult>): Promise<SyncResult> {
  return fn().catch((err: unknown) => ({ error: apisixErrorReason(err) }));
}

/* Paths are listed in the log so that "which route serves this URL" is answerable from the
   log alone -- the question someone debugging a 401 on a callback is actually asking. */
function describeUris(uris: () => string[]): string {
  try {
    return uris().join(", ");
  } catch {
    return "(unresolved)";
  }
}

/* Reported separately and never fatal to the main route: a deployment that cannot create a
   keyless route still serves the whole authenticated API, it just cannot do what that route
   is for -- and that is worth a line in the log that says so. */
function logKeyless(id: string, uris: string, result: SyncResult, consequence: string) {
  if ("error" in result) {
    console.warn(`[apisix] Failed to sync public route "${id}" (${uris}); ${consequence}: ${result.error}`);
  } else {
    console.info(`[apisix] Route "${id}" ${result.created ? "created" : "updated"} -> ${uris} (no key-auth)`);
  }
}

/* One recovery role's host-bound SEP route. Both halves of the pair or neither: a host with
   no upstream would have to borrow the main one, which is the OTHER deployment's database,
   and an upstream with no host would match every host. A pair that is unset removes a route
   an earlier configuration left behind, rather than leaving it serving a retired deployment. */
async function syncRecoveryRoute(routeId: string, role: RecoveryRole, host: string, upstream: string) {
  const id = recoveryRouteId(routeId, role);
  const label = role.toUpperCase();

  if (!host.trim() && !upstream.trim()) {
    if (await routeExists(id)) {
      await deleteRoute(id);
      console.info(`[apisix] Route "${id}" removed (COSMOS_RECOVERY_${label}_HOST/_UPSTREAM unset)`);
    }
    return;
  }
  if (!host.trim() || !upstream.trim()) {
    console.warn(
      `[apisix] Recovery server ${label} not routed: set BOTH COSMOS_RECOVERY_${label}_HOST and COSMOS_RECOVERY_${label}_UPSTREAM`,
    );
    return;
  }

  const result = await attempt(() => createRecoveryRoute(routeId, role, COSMOS_API_ENTRY, host, upstream));
  logKeyless(
    id,
    `host ${host}: ${describeUris(() => sepRouteUris(COSMOS_API_ENTRY))} -> ${upstream}`,
    result,
    `recovery server ${label} is unreachable through the gateway`,
  );
}

/* PUT every route into APISIX (create or update their upstream + URI). Best-effort. */
export async function syncCosmosRoute() {
  let routeId: string;
  try {
    routeId = apisixRouteId();
  } catch (err) {
    console.warn(`[apisix] Routes not synced: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const result = await attempt(() => createRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  if ("error" in result) {
    // The reason matters more than the fact: "ECONNREFUSED" means the gateway isn't up
    // (start APISIX, or fix APISIX_URL), while an HTTP status means it is up and rejected
    // the definition. Reporting only "Failed" sends the reader to the wrong one.
    console.warn(`[apisix] Failed to sync route "${routeId}" -> ${COSMOS_API_URL}: ${result.error}`);
  } else {
    console.info(`[apisix] Route "${routeId}" ${result.created ? "created" : "updated"} -> ${COSMOS_API_URL}`);
  }

  /* Keyed like the main route; its own route only for its CORS (any origin). */
  const walletId = walletRouteId(routeId);
  const walletUris = describeUris(() => walletRouteUris(COSMOS_API_ENTRY));
  const wallet = await attempt(() => createWalletRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  if ("error" in wallet) {
    console.warn(
      `[apisix] Failed to sync route "${walletId}" (${walletUris}); wallet apps cannot sign their users in from their own sites: ${wallet.error}`,
    );
  } else {
    console.info(`[apisix] Route "${walletId}" ${wallet.created ? "created" : "updated"} -> ${walletUris} (key-auth, CORS: any origin)`);
  }

  /* Before the callback route: an earlier release served the payment-link read there, and
     this route must be in place (it outranks that one) before the callback route lets go. */
  const paymentLinks = await attempt(() => createPaymentLinksRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  logKeyless(
    paymentLinksRouteId(routeId),
    `${describeUris(() => paymentLinksRouteUris(COSMOS_API_ENTRY))} (CORS: any origin)`,
    paymentLinks,
    "hosted and embedded checkouts cannot read their payment link",
  );

  const zkCheckout = await attempt(() => createZkCheckoutRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  logKeyless(
    zkCheckoutRouteId(routeId),
    `${describeUris(() => zkCheckoutRouteUris(COSMOS_API_ENTRY))} (CORS: any origin)`,
    zkCheckout,
    "the ZK checkout cannot read or confirm its payment",
  );

  const p2pWebhook = await attempt(() => createP2pWebhookRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  logKeyless(
    p2pWebhookRouteId(routeId),
    `${describeUris(() => p2pWebhookRouteUris(COSMOS_API_ENTRY))} (POST only, no CORS)`,
    p2pWebhook,
    "the P2P marketplace cannot report completed orders, so charges in local money are never marked paid",
  );

  const transferWebhook = await attempt(() => createTransferWebhookRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  logKeyless(
    transferWebhookRouteId(routeId),
    `${describeUris(() => transferWebhookRouteUris(COSMOS_API_ENTRY))} (POST only, no CORS)`,
    transferWebhook,
    "the bank-transfer provider cannot report deposits or conversions, so charges paid by bank transfer are never marked processing or paid",
  );

  /* Before the callback route, for the same reason as the payment-link route: an earlier
     release served this read there, and this route outranks that one. */
  const publicKey = await attempt(() => createPublicKeyRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  logKeyless(
    publicKeyRouteId(routeId),
    `${describeUris(() => publicKeyRouteUris(COSMOS_API_ENTRY))} (CORS: any origin)`,
    publicKey,
    "wallets and wallet apps' sign-in pages cannot read the shared public key",
  );

  const callbackId = callbackRouteId(routeId);
  const callback = await attempt(() => createCallbackRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  logKeyless(
    callbackId,
    describeUris(() => callbackRouteUris(COSMOS_API_ENTRY)),
    callback,
    "the wallet sign-in will not complete and wallet apps' backends cannot fetch the key set",
  );

  /* Retire the Pollar-only route this one replaced, where it lingers: it is keyless and
     points at a path the server no longer serves. After the callback route is in place, as
     before, so a failed sync changes nothing. */
  if (!("error" in callback)) {
    const legacyId = legacyCallbackRouteId(routeId);
    if (await routeExists(legacyId)) {
      await deleteRoute(legacyId);
      console.info(`[apisix] Route "${legacyId}" removed (replaced by "${callbackId}")`);
    }
  }

  const sep = await attempt(() => createSepRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL));
  logKeyless(
    sepRouteId(routeId),
    describeUris(() => sepRouteUris(COSMOS_API_ENTRY)),
    sep,
    "SEP-10 / SEP-30 and stellar.toml discovery are unreachable through the gateway",
  );

  await syncRecoveryRoute(routeId, "a", COSMOS_RECOVERY_A_HOST ?? "", COSMOS_RECOVERY_A_UPSTREAM ?? "");
  await syncRecoveryRoute(routeId, "b", COSMOS_RECOVERY_B_HOST ?? "", COSMOS_RECOVERY_B_UPSTREAM ?? "");

  // Keys minted before a plan's rate changed still carry the old rate in their consumer's
  // forwarder; re-bake them all once per start so a new rate reaches every key.
  const consumers = await syncAllConsumerForwarders().catch(() => null);
  if (consumers) {
    console.info(`[apisix] Consumer forwarders checked: ${consumers.synced} synced, ${consumers.skipped} left alone`);
  }

  return "error" in result ? null : result;
}

let started: Promise<unknown> | null = null;
/* Run the route sync exactly once per server process. Idempotent + non-blocking -- safe to
   call from the middleware on every request; only the first call does any work. */
export function ensureCosmosRouteSynced(): Promise<unknown> {
  if (!started) started = syncCosmosRoute().catch(() => null);
  return started;
}
