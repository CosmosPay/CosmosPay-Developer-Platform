/* apisixKeyless.test.ts: the keyless APISIX routes' URIs and the public payment-link read's
   CORS (src/lib/apisix-keyless.ts).

   Two failures this guards, both silent in production:
   - two routes listing the same URI, which leaves the answer to their priorities (the
     payment-link read and the public-key read used to ride the callback route, with the
     wallet's CORS list, which refused every developer's own site);
   - a cors plugin APISIX rejects (`*` with credentials) or one that admits credentials for
     every origin. */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import {
  callbackRouteUris,
  entryPrefix,
  P2P_WEBHOOK_METHODS,
  P2P_WEBHOOK_PATH,
  p2pWebhookRouteUris,
  TRANSFER_WEBHOOK_METHODS,
  TRANSFER_WEBHOOK_PATH,
  transferWebhookRouteUris,
  WALLET_CORS,
  walletRouteUris,
  PAYMENT_LINKS_CORS,
  PAYMENT_LINKS_METHODS,
  paymentLinksRouteUris,
  PUBLIC_KEY_CORS,
  PUBLIC_KEY_METHODS,
  PUBLIC_KEY_PATH,
  publicKeyRouteUris,
  ZK_CHECKOUT_CORS,
  ZK_CHECKOUT_METHODS,
  zkCheckoutRouteUris,
} from '@/lib/apisix-keyless';

// apisix/plugins/cors.lua: origins_pattern, the schema of allow_origins.
const APISIX_ORIGINS_PATTERN = /^(\*|\*\*|null|\w+:\/\/[^,]+(,\w+:\/\/[^,]+)*)$/;

test('the entry prefix drops quotes, the wildcard and trailing slashes', () => {
  assert.equal(entryPrefix('/cosmos-api/*'), '/cosmos-api');
  assert.equal(entryPrefix('"/cosmos-api/*"'), '/cosmos-api');
  assert.equal(entryPrefix(' /cosmos-api/ '), '/cosmos-api');
});

test("the callback route serves the sign-in callback and every wallet app's key set, not payment links nor the public key", () => {
  assert.deepEqual(callbackRouteUris('/cosmos-api/*'), [
    '/cosmos-api/v1/wallet/auth/oauth/callback/*',
    '/cosmos-api/v1/wallet-apps/jwks/*',
  ]);
  assert.ok(!callbackRouteUris('/cosmos-api/*').some((uri) => uri.includes('/payment-links')));
  assert.ok(!callbackRouteUris('/cosmos-api/*').some((uri) => uri.includes('/public-key')));
});

test('the public-key read has its own route: one exact URI, GET and the preflight, apart from every other route', () => {
  assert.equal(PUBLIC_KEY_PATH, '/v1/public-key');
  assert.deepEqual(publicKeyRouteUris('/cosmos-api/*'), ['/cosmos-api/v1/public-key']);
  assert.deepEqual(publicKeyRouteUris('"/cosmos-api/"'), ['/cosmos-api/v1/public-key']);
  assert.deepEqual(PUBLIC_KEY_METHODS, ['GET', 'OPTIONS']);
  const others = new Set([
    ...callbackRouteUris('/cosmos-api/*'),
    ...paymentLinksRouteUris('/cosmos-api/*'),
    ...zkCheckoutRouteUris('/cosmos-api/*'),
    ...p2pWebhookRouteUris('/cosmos-api/*'),
    ...transferWebhookRouteUris('/cosmos-api/*'),
    ...walletRouteUris('/cosmos-api/*'),
  ]);
  for (const uri of publicKeyRouteUris('/cosmos-api/*')) {
    // Exact, never a prefix: nothing under it may lose its authentication.
    assert.ok(!uri.includes('*'), uri);
    assert.ok(!others.has(uri), uri);
    for (const other of others) if (other.endsWith('/*')) assert.ok(!uri.startsWith(other.slice(0, -1)), `${uri} under ${other}`);
  }
});

test("the public-key read's CORS admits any origin, without credentials, in a shape APISIX accepts", () => {
  // Wallet apps' sign-in pages read it from their developers' own sites.
  assert.equal(PUBLIC_KEY_CORS.allow_origins, '*');
  assert.match(PUBLIC_KEY_CORS.allow_origins, APISIX_ORIGINS_PATTERN);
  // APISIX refuses `*` with credentials, and credentials for every origin must never be on.
  assert.equal(PUBLIC_KEY_CORS.allow_credential, false);
  assert.ok(!('allow_origins_by_regex' in PUBLIC_KEY_CORS));
  assert.equal(PUBLIC_KEY_CORS.allow_methods, 'GET,OPTIONS');
  // Never an API key header: the read is keyless.
  const allowed = PUBLIC_KEY_CORS.allow_headers.split(',').map((h) => h.toLowerCase());
  for (const header of ['authorization', 'apikey', 'x-wallet-session']) assert.ok(!allowed.includes(header), header);
  assert.match(PUBLIC_KEY_CORS.expose_headers, /(^|,)Retry-After(,|$)/);
});

test('the payment-link read has its own route, and no URI is listed by two routes', () => {
  assert.deepEqual(paymentLinksRouteUris('/cosmos-api/*'), ['/cosmos-api/v1/payment-links/*']);
  const callback = new Set(callbackRouteUris('/cosmos-api/*'));
  for (const uri of paymentLinksRouteUris('/cosmos-api/*')) assert.ok(!callback.has(uri), uri);
});

test('the payment-link route is the read, its preflight and the payer envelope build', () => {
  assert.deepEqual(PAYMENT_LINKS_METHODS, ['GET', 'POST', 'OPTIONS']);
  assert.equal(PAYMENT_LINKS_CORS.allow_methods, 'GET,POST,OPTIONS');
});

test('its CORS admits any origin, without credentials, in a shape APISIX accepts', () => {
  assert.equal(PAYMENT_LINKS_CORS.allow_origins, '*');
  assert.match(PAYMENT_LINKS_CORS.allow_origins, APISIX_ORIGINS_PATTERN);
  // APISIX refuses `*` with credentials, and credentials for every origin must never be on.
  assert.equal(PAYMENT_LINKS_CORS.allow_credential, false);
  assert.ok(!('allow_origins_by_regex' in PAYMENT_LINKS_CORS));
  // A 429 must tell the page when to come back (fetchPaymentLink reads Retry-After).
  assert.match(PAYMENT_LINKS_CORS.expose_headers, /(^|,)Retry-After(,|$)/);
});

test('its preflight lets the direct flow send the payer session, and never an API key', () => {
  const allowed = PAYMENT_LINKS_CORS.allow_headers.split(',');
  // The direct flow of a charge in local money sends its sealed session on every call after the
  // login, and the login names the email's language: without them the browser never sends the call.
  for (const header of ['Content-Type', 'X-Payer-Session', 'Accept-Language']) assert.ok(allowed.includes(header), header);
  // Keyless: no credential header of ours is invited from any origin.
  for (const header of ['Authorization', 'apikey', 'X-API-KEY']) assert.ok(!allowed.some((h) => h.toLowerCase() === header.toLowerCase()), header);
});

test('the ZK checkout has its own prefix, apart from every authenticated ZK route', () => {
  assert.deepEqual(zkCheckoutRouteUris('/cosmos-api/*'), ['/cosmos-api/v1/zk-checkout/*']);
  // The authenticated routes live under /v1/zk-payments: a keyless prefix there would take them.
  for (const uri of zkCheckoutRouteUris('/cosmos-api/*')) assert.ok(!uri.includes('/zk-payments'), uri);
  const others = new Set([...callbackRouteUris('/cosmos-api/*'), ...paymentLinksRouteUris('/cosmos-api/*')]);
  for (const uri of zkCheckoutRouteUris('/cosmos-api/*')) assert.ok(!others.has(uri), uri);
});

test('the P2P marketplace webhook is one exact keyless URI, POST only, apart from every other route', () => {
  assert.equal(P2P_WEBHOOK_PATH, '/v1/onramp/p2p/webhooks');
  assert.deepEqual(p2pWebhookRouteUris('/cosmos-api/*'), ['/cosmos-api/v1/onramp/p2p/webhooks']);
  assert.deepEqual(p2pWebhookRouteUris('"/cosmos-api/"'), ['/cosmos-api/v1/onramp/p2p/webhooks']);
  // Exact, never a prefix: sessions, quotes and payment requests under /v1/onramp are a consumer's.
  for (const uri of p2pWebhookRouteUris('/cosmos-api/*')) assert.ok(!uri.includes('*'), uri);
  assert.deepEqual(P2P_WEBHOOK_METHODS, ['POST']);
  const others = new Set([...callbackRouteUris('/cosmos-api/*'), ...paymentLinksRouteUris('/cosmos-api/*'), ...zkCheckoutRouteUris('/cosmos-api/*')]);
  for (const uri of p2pWebhookRouteUris('/cosmos-api/*')) {
    assert.ok(!others.has(uri), uri);
    // No other keyless prefix swallows it either (their wildcards end in `/*`).
    for (const other of others) if (other.endsWith('/*')) assert.ok(!uri.startsWith(other.slice(0, -1)), `${uri} under ${other}`);
  }
});

test('the bank-transfer webhook is one exact keyless URI, POST only, apart from every other route', () => {
  assert.equal(TRANSFER_WEBHOOK_PATH, '/v1/onramp/transfer/webhooks');
  assert.deepEqual(transferWebhookRouteUris('/cosmos-api/*'), ['/cosmos-api/v1/onramp/transfer/webhooks']);
  assert.deepEqual(transferWebhookRouteUris('"/cosmos-api/"'), ['/cosmos-api/v1/onramp/transfer/webhooks']);
  // Exact, never a prefix: the seller's transfer account (/v1/onramp/transfer/account) is a consumer's.
  for (const uri of transferWebhookRouteUris('/cosmos-api/*')) {
    assert.ok(!uri.includes('*'), uri);
    assert.ok(!'/cosmos-api/v1/onramp/transfer/account'.startsWith(uri), uri);
  }
  assert.deepEqual(TRANSFER_WEBHOOK_METHODS, ['POST']);
  const others = new Set([
    ...callbackRouteUris('/cosmos-api/*'),
    ...paymentLinksRouteUris('/cosmos-api/*'),
    ...zkCheckoutRouteUris('/cosmos-api/*'),
    ...p2pWebhookRouteUris('/cosmos-api/*'),
  ]);
  for (const uri of transferWebhookRouteUris('/cosmos-api/*')) {
    assert.ok(!others.has(uri), uri);
    for (const other of others) if (other.endsWith('/*')) assert.ok(!uri.startsWith(other.slice(0, -1)), `${uri} under ${other}`);
  }
});

test('the ZK checkout route is its read, its confirm and the preflight, any origin without credentials', () => {
  assert.deepEqual(ZK_CHECKOUT_METHODS, ['GET', 'POST', 'OPTIONS']);
  assert.equal(ZK_CHECKOUT_CORS.allow_methods, 'GET,POST,OPTIONS');
  assert.match(ZK_CHECKOUT_CORS.allow_origins, APISIX_ORIGINS_PATTERN);
  assert.equal(ZK_CHECKOUT_CORS.allow_credential, false);
  assert.match(ZK_CHECKOUT_CORS.allow_headers, /(^|,)Content-Type(,|$)/);
});

test('the wallet route narrows the main route to /v1/wallet/*, never the wallet apps registry', () => {
  assert.deepEqual(walletRouteUris('/cosmos-api/*'), ['/cosmos-api/v1/wallet/*']);
  assert.deepEqual(walletRouteUris('"/cosmos-api/"'), ['/cosmos-api/v1/wallet/*']);
  const [prefix] = walletRouteUris('/cosmos-api/*').map((uri) => uri.slice(0, -1));
  // The sign-in and backups are under it; the registry and the key sets are not.
  assert.ok('/cosmos-api/v1/wallet/auth/email/start'.startsWith(prefix));
  assert.ok('/cosmos-api/v1/wallet/backup'.startsWith(prefix));
  assert.ok(!'/cosmos-api/v1/wallet-apps'.startsWith(prefix));
  assert.ok(!'/cosmos-api/v1/wallet-apps/jwks/app_1'.startsWith(prefix));
  // No URI listed twice: the callback route keeps its own exact entries under it.
  const others = new Set([
    ...callbackRouteUris('/cosmos-api/*'),
    ...paymentLinksRouteUris('/cosmos-api/*'),
    ...zkCheckoutRouteUris('/cosmos-api/*'),
    ...p2pWebhookRouteUris('/cosmos-api/*'),
    ...transferWebhookRouteUris('/cosmos-api/*'),
  ]);
  for (const uri of walletRouteUris('/cosmos-api/*')) assert.ok(!others.has(uri), uri);
});

test("the wallet route's CORS admits any origin without credentials and lets an app's sign-in through", () => {
  assert.equal(WALLET_CORS.allow_origins, '*');
  assert.match(WALLET_CORS.allow_origins, APISIX_ORIGINS_PATTERN);
  // APISIX refuses `*` with credentials, and credentials for every origin must never be on.
  assert.equal(WALLET_CORS.allow_credential, false);
  assert.ok(!('allow_origins_by_regex' in WALLET_CORS));
  const allowed = WALLET_CORS.allow_headers.split(',');
  // The key, the sealed session and the app's id: without one in the preflight the browser never sends the call.
  for (const header of ['Content-Type', 'apikey', 'X-Wallet-Session', 'X-Cosmos-App', 'X-Cosmos-Trace-Id']) assert.ok(allowed.includes(header), header);
  assert.match(WALLET_CORS.expose_headers, /(^|,)Retry-After(,|$)/);
  for (const method of ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']) assert.ok(WALLET_CORS.allow_methods.split(',').includes(method), method);
});
