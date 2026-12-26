/* apisixUpstream.test.ts: the pure half of the APISIX route sync (src/lib/apisix-upstream.ts).

   The single-upstream case is asserted first and most carefully: it is what every deployment
   already runs, and a change that "added replicas" by altering the one node it produces would
   move production's gateway with nothing else in the build noticing. */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import {
  normalizeUpstreamHost,
  resolveApisixRouteId,
  rewriteLeavesPath,
  routeHost,
  upstreamBaseUrls,
  upstreamNodes,
} from '@/lib/apisix-upstream';

test('one upstream produces exactly the node it always did', () => {
  assert.deepEqual(upstreamNodes('http://localhost:3000'), { 'localhost:3000': 1 });
  assert.deepEqual(upstreamNodes('"community:3000"'), { 'community:3000': 1 });
  assert.deepEqual(upstreamNodes('https://api.example.com'), { 'api.example.com:443': 1 });
  assert.equal(normalizeUpstreamHost('http://api.example.com'), 'api.example.com:80');
});

test('a comma-separated list is one equal-weight node per replica', () => {
  assert.deepEqual(upstreamNodes('10.0.0.1:3000, 10.0.0.2:3000 ,10.0.0.3:3000'), {
    '10.0.0.1:3000': 1,
    '10.0.0.2:3000': 1,
    '10.0.0.3:3000': 1,
  });
});

test('empty entries are skipped and duplicates do not double a share', () => {
  assert.deepEqual(upstreamNodes('a:1,,a:1, '), { 'a:1': 1 });
  assert.deepEqual(upstreamNodes(''), {});
});

test('the default rewrite leaves the stellar.toml path alone', () => {
  assert.equal(rewriteLeavesPath('^/cosmos-api/(.*)', '/.well-known/stellar.toml'), true);
  assert.equal(rewriteLeavesPath('^/(.*)', '/.well-known/stellar.toml'), false);
  // A pattern JS cannot compile is treated as touching it: refuse on a doubt.
  assert.equal(rewriteLeavesPath('(', '/.well-known/stellar.toml'), false);
});

test('a route host is a bare lowercase hostname, whatever was pasted', () => {
  assert.equal(routeHost('https://Recovery-A.example.com/cosmos-api'), 'recovery-a.example.com');
  assert.equal(routeHost('recovery-b.example.com:8443'), 'recovery-b.example.com');
  assert.equal(routeHost('recovery-b.example.com'), 'recovery-b.example.com');
});

test('a replica list becomes one base URL per replica, never one joined URL', () => {
  assert.deepEqual(upstreamBaseUrls('http://192.168.1.103:3000'), ['http://192.168.1.103:3000']);
  assert.deepEqual(upstreamBaseUrls('http://a:3000, b:3001/ ,http://a:3000'), ['http://a:3000', 'http://b:3001']);
  assert.deepEqual(upstreamBaseUrls('"https://api.example.com/"'), ['https://api.example.com']);
  assert.deepEqual(upstreamBaseUrls(''), []);
});

test('the route id reads APISIX_ROUTE_ID and falls back to its old misspelling (#255)', () => {
  assert.equal(resolveApisixRouteId('cosmos-api-keys', ''), 'cosmos-api-keys');
  // A .env written before the rename keeps syncing the same routes.
  assert.equal(resolveApisixRouteId('', 'cosmos-api-keys'), 'cosmos-api-keys');
  assert.equal(resolveApisixRouteId(undefined, ' legacy-id '), 'legacy-id');
  // The new name wins when both are set.
  assert.equal(resolveApisixRouteId('new-id', 'old-id'), 'new-id');
  assert.throws(() => resolveApisixRouteId('', '  '), /APISIX_ROUTE_ID is not set/);
  assert.throws(() => resolveApisixRouteId(undefined, undefined), /APISIX_ROUTE_ID is not set/);
});
