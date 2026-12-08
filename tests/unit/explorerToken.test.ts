/* explorerToken.test.ts: the Cosmos Explorer's bearer token (src/lib/explorer/token.ts), checked with
   RSA keys generated here and a JWKS answered locally (a local key set, and a fake fetch serving the
   discovery document and the key set for the remote lookup). Every token problem must come back as
   the same `invalid_token`, never naming the check that failed. */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { SignJWT, base64url, createLocalJWKSet, exportJWK, exportSPKI, generateKeyPair, type JWK } from 'jose';

import {
  bearerToken,
  createExplorerKeys,
  discoveryUrl,
  explorerOidcConfig,
  isUserUuid,
  jwksUriFromDiscovery,
  verifyExplorerToken,
} from '@/lib/explorer/token';

const ISSUER = 'https://auth.cosmospay.lat/application/o/explorer/';
const CLIENT_ID = 'cosmos-explorer-client';
const SUB = '3f6c1b2a-9d4e-4f5a-8b7c-1d2e3f4a5b6c';
const INVALID = { ok: false, error: 'invalid_token' } as const;

async function rsaKey(kid: string) {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' };
  return { publicKey, privateKey, jwk, kid };
}

const main = await rsaKey('key-1');
const other = await rsaKey('key-2');
const localKeys = createLocalJWKSet({ keys: [main.jwk] });

type Claims = Record<string, unknown>;

/** A token as Authentik signs it for the explorer, with any claim overridden or removed (`undefined`). */
async function token(overrides: Claims = {}, key = main): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims: Claims = {
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: SUB,
    iat: now,
    exp: now + 300,
    email: 'someone@example.com',
    email_verified: true,
    ...overrides,
  };
  for (const k of Object.keys(claims)) if (claims[k] === undefined) delete claims[k];
  return new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: key.kid, typ: 'JWT' }).sign(key.privateKey);
}

const verify = (jwt: string) => verifyExplorerToken(jwt, { issuer: ISSUER, clientId: CLIENT_ID, keys: localKeys });

test('a token Authentik signed for the explorer gives its sub', async () => {
  assert.deepEqual(await verify(await token()), { ok: true, subject: SUB });
});

test('the audience must be exactly the explorer client id', async () => {
  assert.deepEqual(await verify(await token({ aud: 'cosmos-pay-platform' })), INVALID);
  assert.deepEqual(await verify(await token({ aud: [CLIENT_ID, 'another-client'] })), INVALID);
  assert.deepEqual(await verify(await token({ aud: undefined })), INVALID);
  assert.deepEqual(await verify(await token({ aud: [CLIENT_ID] })), { ok: true, subject: SUB });
});

test('the issuer must be exactly the configured one', async () => {
  assert.deepEqual(await verify(await token({ iss: 'https://auth.cosmospay.lat/application/o/cosmos/' })), INVALID);
  assert.deepEqual(await verify(await token({ iss: ISSUER.replace(/\/$/, '') })), INVALID);
  assert.deepEqual(await verify(await token({ iss: 'https://evil.example/application/o/explorer/' })), INVALID);
  assert.deepEqual(await verify(await token({ iss: undefined })), INVALID);
});

test('an expired token is refused, inside the leeway it still passes', async () => {
  const now = Math.floor(Date.now() / 1000);
  assert.deepEqual(await verify(await token({ iat: now - 900, exp: now - 120 })), INVALID);
  assert.deepEqual(await verify(await token({ iat: now - 900, exp: now - 10 })), { ok: true, subject: SUB });
});

test('a token without exp, or not valid yet, is refused', async () => {
  const now = Math.floor(Date.now() / 1000);
  assert.deepEqual(await verify(await token({ exp: undefined })), INVALID);
  assert.deepEqual(await verify(await token({ nbf: now + 120 })), INVALID);
  assert.deepEqual(await verify(await token({ nbf: now + 10 })), { ok: true, subject: SUB });
});

test('alg none is refused', async () => {
  const now = Math.floor(Date.now() / 1000);
  const enc = (v: unknown) => base64url.encode(JSON.stringify(v));
  const unsigned = `${enc({ alg: 'none', typ: 'JWT' })}.${enc({ iss: ISSUER, aud: CLIENT_ID, sub: SUB, exp: now + 300 })}.`;
  assert.deepEqual(await verify(unsigned), INVALID);
});

test('HS256 is refused, even keyed with the public key (algorithm confusion)', async () => {
  const pem = new TextEncoder().encode(await exportSPKI(main.publicKey));
  const now = Math.floor(Date.now() / 1000);
  const hs = await new SignJWT({ iss: ISSUER, aud: CLIENT_ID, sub: SUB, exp: now + 300 })
    .setProtectedHeader({ alg: 'HS256', kid: main.kid })
    .sign(pem);
  assert.deepEqual(await verify(hs), INVALID);
});

test('a signature by another key, an unknown key id or a changed payload is refused', async () => {
  // Another key claiming the known key id.
  const forged = await token({}, { ...other, kid: main.kid });
  assert.deepEqual(await verify(forged), INVALID);
  // A key the JWKS does not hold.
  assert.deepEqual(await verify(await token({}, other)), INVALID);
  // The payload swapped after signing.
  const [header, , signature] = (await token()).split('.');
  const swapped = base64url.encode(JSON.stringify({ iss: ISSUER, aud: CLIENT_ID, sub: '00000000-0000-4000-8000-000000000000', exp: Math.floor(Date.now() / 1000) + 300 }));
  assert.deepEqual(await verify(`${header}.${swapped}.${signature}`), INVALID);
  assert.deepEqual(await verify('not.a.jwt'), INVALID);
});

test('a sub that is not an Authentik user UUID is refused (an email never reaches the account lookup)', async () => {
  assert.deepEqual(await verify(await token({ sub: 'someone@example.com' })), INVALID);
  assert.deepEqual(await verify(await token({ sub: 'akadmin' })), INVALID);
  assert.deepEqual(await verify(await token({ sub: undefined })), INVALID);
  assert.equal(isUserUuid(SUB), true);
  assert.equal(isUserUuid(SUB.toUpperCase()), true);
  assert.equal(isUserUuid(`${SUB}x`), false);
  assert.equal(isUserUuid(42), false);
});

test('the bearer header is parsed strictly', () => {
  assert.equal(bearerToken('Bearer a.b.c'), 'a.b.c');
  assert.equal(bearerToken('bearer   a-_.b-_.c-_ '), 'a-_.b-_.c-_');
  assert.equal(bearerToken('Bearer a.b.'), 'a.b.');
  assert.equal(bearerToken(null), null);
  assert.equal(bearerToken(''), null);
  assert.equal(bearerToken('Basic dXNlcjpwYXNz'), null);
  assert.equal(bearerToken('Bearer a.b'), null);
  assert.equal(bearerToken('Bearer a.b.c d.e.f'), null);
  assert.equal(bearerToken('Bearer a.b.c\nX: y'), null);
  assert.equal(bearerToken(`Bearer ${'a'.repeat(9000)}.b.c`), null);
});

test('the link is off until both values are set, and the issuer is https (http only on loopback)', () => {
  assert.deepEqual(explorerOidcConfig(` ${ISSUER} `, ` ${CLIENT_ID} `), { issuer: ISSUER, clientId: CLIENT_ID });
  assert.equal(explorerOidcConfig(ISSUER, ''), null);
  assert.equal(explorerOidcConfig(undefined, CLIENT_ID), null);
  assert.equal(explorerOidcConfig('http://auth.cosmospay.lat/application/o/explorer/', CLIENT_ID), null);
  assert.equal(explorerOidcConfig('not a url', CLIENT_ID), null);
  assert.equal(explorerOidcConfig(`${ISSUER}?x=1`, CLIENT_ID), null);
  assert.equal(explorerOidcConfig(ISSUER, 'has space'), null);
  assert.deepEqual(explorerOidcConfig('http://localhost:9000/application/o/explorer/', CLIENT_ID), {
    issuer: 'http://localhost:9000/application/o/explorer/',
    clientId: CLIENT_ID,
  });
});

test('discovery is the issuer\'s own: exact issuer, keys on its origin', () => {
  assert.equal(discoveryUrl(ISSUER), 'https://auth.cosmospay.lat/application/o/explorer/.well-known/openid-configuration');
  assert.equal(discoveryUrl(ISSUER.replace(/\/$/, '')), discoveryUrl(ISSUER));
  const jwks = 'https://auth.cosmospay.lat/application/o/explorer/jwks/';
  assert.equal(jwksUriFromDiscovery({ issuer: ISSUER, jwks_uri: jwks }, ISSUER), jwks);
  assert.equal(jwksUriFromDiscovery({ issuer: 'https://auth.cosmospay.lat/application/o/cosmos/', jwks_uri: jwks }, ISSUER), null);
  assert.equal(jwksUriFromDiscovery({ issuer: ISSUER, jwks_uri: 'https://evil.example/jwks/' }, ISSUER), null);
  assert.equal(jwksUriFromDiscovery({ issuer: ISSUER }, ISSUER), null);
  assert.equal(jwksUriFromDiscovery(null, ISSUER), null);
});

/* A fake Authentik: the discovery document and a key set that can be swapped (a rotation). */
function fakeAuthentik(initialKeys: JWK[]) {
  let keys = initialKeys;
  let down = false;
  const calls = { discovery: 0, jwks: 0 };
  const jwksUrl = `${ISSUER}jwks/`;
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (down) throw new TypeError('fetch failed');
    if (url === discoveryUrl(ISSUER)) {
      calls.discovery++;
      return new Response(JSON.stringify({ issuer: ISSUER, jwks_uri: jwksUrl }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url === jwksUrl) {
      calls.jwks++;
      return new Response(JSON.stringify({ keys }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return {
    fetch: fetchImpl,
    calls,
    rotate(next: JWK[]) {
      keys = next;
    },
    setDown(value: boolean) {
      down = value;
    },
  };
}

test('the remote key set is found through discovery, cached, and refetched when the key rotates', async () => {
  const authentik = fakeAuthentik([main.jwk]);
  const keys = createExplorerKeys(ISSUER, { fetch: authentik.fetch, cooldownMs: 0 });
  const check = (jwt: string) => verifyExplorerToken(jwt, { issuer: ISSUER, clientId: CLIENT_ID, keys });

  assert.deepEqual(await check(await token()), { ok: true, subject: SUB });
  assert.deepEqual(await check(await token()), { ok: true, subject: SUB });
  assert.deepEqual(authentik.calls, { discovery: 1, jwks: 1 });

  // Authentik signs with a new key: a token with its id makes the set refetch once.
  authentik.rotate([main.jwk, other.jwk]);
  assert.deepEqual(await check(await token({}, other)), { ok: true, subject: SUB });
  assert.deepEqual(authentik.calls, { discovery: 1, jwks: 2 });
});

test('an issuer that cannot be reached is unavailable, not an invalid token', async () => {
  const authentik = fakeAuthentik([main.jwk]);
  authentik.setDown(true);
  const keys = createExplorerKeys(ISSUER, { fetch: authentik.fetch, retryMs: 0 });
  const check = (jwt: string) => verifyExplorerToken(jwt, { issuer: ISSUER, clientId: CLIENT_ID, keys });
  assert.deepEqual(await check(await token()), { ok: false, error: 'unavailable' });

  // Back up: discovery is tried again and the token passes.
  authentik.setDown(false);
  assert.deepEqual(await check(await token()), { ok: true, subject: SUB });

  // A token problem with the issuer up is still invalid_token.
  assert.deepEqual(await check(await token({ aud: 'someone-else' })), INVALID);
});

test('a discovery document naming another issuer makes the keys unavailable', async () => {
  const fetchImpl = (async () =>
    new Response(JSON.stringify({ issuer: 'https://auth.cosmospay.lat/application/o/cosmos/', jwks_uri: `${ISSUER}jwks/` }), { status: 200 })) as typeof fetch;
  const keys = createExplorerKeys(ISSUER, { fetch: fetchImpl });
  assert.deepEqual(await verifyExplorerToken(await token(), { issuer: ISSUER, clientId: CLIENT_ID, keys }), { ok: false, error: 'unavailable' });
});
