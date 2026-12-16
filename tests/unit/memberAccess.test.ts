/* memberAccess.test.ts: what a person keeps in an organization once they leave it
   (src/lib/member-access.ts). Their keys for that organization are revoked and nobody else's;
   their Discord links go through the Discord unlink, never a bare key revocation; and anything that
   cannot be read or revoked is a failure, never "nothing to revoke". */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import {
  findOrphanKeys,
  keysToRevoke,
  revokeOrgAccess,
  type HeldDiscordLink,
  type HeldKey,
  type RevokeDeps,
} from '@/lib/member-access';

interface World {
  keys: Map<string, HeldKey[]>;
  links: HeldDiscordLink[];
  revoked: string[];
  unlinked: string[];
}

function world(keys: Record<string, HeldKey[]>, links: HeldDiscordLink[] = []): World {
  return { keys: new Map(Object.entries(keys)), links, revoked: [], unlinked: [] };
}

function deps(w: World, overrides: Partial<RevokeDeps> = {}): RevokeDeps {
  return {
    listKeys: async (userId) => w.keys.get(userId) ?? [],
    revokeKey: async (keyId) => {
      w.revoked.push(keyId);
      return true;
    },
    discordLinks: async () => w.links,
    unlinkDiscord: async (linkId) => {
      w.unlinked.push(linkId);
      return true;
    },
    ...overrides,
  };
}

test("keysToRevoke keeps only the organization's keys that no Discord link holds", () => {
  const keys: HeldKey[] = [
    { id: 'cosmos_a', org: 'org1' },
    { id: 'cosmos_b', org: 'org2' },
    { id: 'cosmos_c', org: null },
    { id: 'cosmos_d', org: 'org1' },
  ];
  assert.deepEqual(keysToRevoke(keys, 'org1', new Set(['cosmos_d'])), [{ id: 'cosmos_a', org: 'org1' }]);
});

test("a removed member loses their keys for the organization, and only those", async () => {
  const w = world({
    alice: [
      { id: 'cosmos_a1', org: 'org1' },
      { id: 'cosmos_a2', org: 'org1' },
      { id: 'cosmos_a3', org: 'org2' },
      { id: 'cosmos_a4', org: null },
    ],
    bob: [{ id: 'cosmos_b1', org: 'org1' }],
  });
  const out = await revokeOrgAccess('org1', ['alice'], deps(w));
  assert.equal(out.ok, true);
  assert.equal(out.keysRevoked, 2);
  assert.deepEqual(w.revoked.sort(), ['cosmos_a1', 'cosmos_a2']);
});

test("their Discord links are unlinked through the Discord path, not revoked bare", async () => {
  const w = world(
    { alice: [{ id: 'cosmos_a1', org: 'org1' }, { id: 'cosmos_discord', org: 'org1' }] },
    [
      { id: 'link1', createdById: 'alice', apiKeyId: 'cosmos_discord' },
      { id: 'link2', createdById: 'bob', apiKeyId: 'cosmos_bobdiscord' },
    ],
  );
  const out = await revokeOrgAccess('org1', ['alice'], deps(w));
  assert.equal(out.ok, true);
  assert.equal(out.discordUnlinked, 1);
  assert.deepEqual(w.unlinked, ['link1']);
  assert.deepEqual(w.revoked, ['cosmos_a1']);
});

test("a Discord link that cannot be unlinked keeps its key and fails the revocation", async () => {
  const w = world(
    { alice: [{ id: 'cosmos_discord', org: 'org1' }] },
    [{ id: 'link1', createdById: 'alice', apiKeyId: 'cosmos_discord' }],
  );
  const out = await revokeOrgAccess('org1', ['alice'], deps(w, { unlinkDiscord: async () => false }));
  assert.equal(out.ok, false);
  assert.deepEqual(out.failedLinks, ['link1']);
  assert.deepEqual(w.revoked, []);
});

test("keys that cannot be listed are a failure, never nothing to revoke", async () => {
  const w = world({});
  const out = await revokeOrgAccess('org1', ['alice'], deps(w, { listKeys: async () => null }));
  assert.equal(out.ok, false);
  assert.deepEqual(out.failedKeys, ['list:alice']);

  const thrown = await revokeOrgAccess('org1', ['alice'], deps(w, {
    listKeys: async () => {
      throw new Error('gateway down');
    },
  }));
  assert.equal(thrown.ok, false);
});

test("Discord links that cannot be read are a failure, and the keys are still revoked", async () => {
  const w = world({ alice: [{ id: 'cosmos_a1', org: 'org1' }] });
  const out = await revokeOrgAccess('org1', ['alice'], deps(w, { discordLinks: async () => null }));
  assert.equal(out.ok, false);
  assert.deepEqual(out.failedLinks, ['list']);
  assert.deepEqual(w.revoked, ['cosmos_a1']);
});

test("a key that cannot be revoked is named and fails the revocation", async () => {
  const w = world({ alice: [{ id: 'cosmos_a1', org: 'org1' }, { id: 'cosmos_a2', org: 'org1' }] });
  const out = await revokeOrgAccess('org1', ['alice'], deps(w, {
    revokeKey: async (keyId) => keyId !== 'cosmos_a2',
  }));
  assert.equal(out.ok, false);
  assert.equal(out.keysRevoked, 1);
  assert.deepEqual(out.failedKeys, ['cosmos_a2']);
});

test("deleting an organization takes every member's keys and links", async () => {
  const w = world(
    {
      alice: [{ id: 'cosmos_a1', org: 'org1' }],
      bob: [{ id: 'cosmos_b1', org: 'org1' }, { id: 'cosmos_b2', org: 'org9' }],
      carol: [],
    },
    [{ id: 'link1', createdById: 'carol', apiKeyId: 'cosmos_c_discord' }],
  );
  const out = await revokeOrgAccess('org1', ['alice', 'bob', 'carol', 'bob'], deps(w));
  assert.equal(out.ok, true);
  assert.equal(out.keysRevoked, 2);
  assert.equal(out.discordUnlinked, 1);
  assert.deepEqual(w.revoked.sort(), ['cosmos_a1', 'cosmos_b1']);
});

test("findOrphanKeys names keys whose holder left the organization or whose organization is gone", () => {
  const orphans = findOrphanKeys(
    [
      { userId: 'alice', keys: [{ id: 'cosmos_a1', org: 'org1' }, { id: 'cosmos_a2', org: 'org2' }, { id: 'cosmos_a3', org: null }] },
      { userId: 'bob', keys: [{ id: 'cosmos_b1', org: 'org1' }, { id: 'cosmos_b2', org: 'gone' }] },
    ],
    [
      { orgId: 'org1', userId: 'alice' },
      { orgId: 'org2', userId: 'carol' },
    ],
    new Set(['org1', 'org2']),
    new Map([['cosmos_b1', 'link7']]),
  );
  assert.deepEqual(orphans, [
    { userId: 'alice', keyId: 'cosmos_a2', org: 'org2', orgExists: true, discordLinkId: null },
    { userId: 'bob', keyId: 'cosmos_b1', org: 'org1', orgExists: true, discordLinkId: 'link7' },
    { userId: 'bob', keyId: 'cosmos_b2', org: 'gone', orgExists: false, discordLinkId: null },
  ]);
});

test("nobody to revoke reads nothing", async () => {
  let read = false;
  const out = await revokeOrgAccess('org1', [], {
    listKeys: async () => {
      read = true;
      return [];
    },
    revokeKey: async () => true,
    discordLinks: async () => {
      read = true;
      return [];
    },
    unlinkDiscord: async () => true,
  });
  assert.equal(out.ok, true);
  assert.equal(read, false);
});
