/* What a person keeps in an organization once they leave it: nothing. Removing a member and
   deleting an organization both run revokeOrgAccess, which takes away every API key the person
   holds for that organization and unlinks every Discord server they linked to it.

   Why it is needed: an API key lives on its creator's gateway consumer (src/utils/apisix.ts),
   labelled with the organization it was made for, and the gateway forwards that organization and
   its plan to the Payments API on every call. Deleting the membership row alone left those keys
   working, so a removed member kept calling the API as the organization, on its plan, for as
   long as they liked.

   A Discord link's key also lives on the consumer of the member who linked the server, so it is
   unlinked through the Discord path (the bot told, the key revoked, the row deleted) rather than
   revoked bare, which would leave the row pointing at a dead key and the bot unaware.

   Pure: the gateway and the database come in as `deps`, so the rules are tested without either
   (tests/unit/memberAccess.test.ts). Fails closed: a list of keys or links that cannot be read is
   a failure, never "nothing to revoke". */

/** One API key as the gateway lists it: its id and the organization its label names. */
export interface HeldKey {
  id: string;
  org: string | null;
}

/** One Discord link of the organization: its id, the member who made it and its key's id. */
export interface HeldDiscordLink {
  id: string;
  createdById: string;
  apiKeyId: string;
}

export interface RevokeDeps {
  /** Every key on the person's consumer; null when the gateway could not be read. */
  listKeys(userId: string): Promise<HeldKey[] | null>;
  /** Whether the key is gone (revoked now, or already absent). */
  revokeKey(keyId: string, userId: string): Promise<boolean>;
  /** The organization's Discord links; null when they could not be read. */
  discordLinks(): Promise<HeldDiscordLink[] | null>;
  /** Whether the link is gone: bot told, key revoked, row deleted (src/lib/discord-unlink.ts). */
  unlinkDiscord(linkId: string): Promise<boolean>;
}

export interface RevokeOutcome {
  /** Every key and link was taken away. */
  ok: boolean;
  keysRevoked: number;
  discordUnlinked: number;
  /** Keys still held: their ids, or `list:<userId>` when that person's keys could not be read. */
  failedKeys: string[];
  /** Links still in place: their ids, or `list` when the links could not be read. */
  failedLinks: string[];
}

/** The keys of `keys` labelled with `orgId`, leaving out the ones a Discord link holds. */
export function keysToRevoke(keys: HeldKey[], orgId: string, linkKeyIds: ReadonlySet<string>): HeldKey[] {
  return keys.filter((key) => key.org === orgId && !linkKeyIds.has(key.id));
}

/** A key whose holder is no longer a member of the organization its label names. */
export interface OrphanKey {
  userId: string;
  keyId: string;
  org: string;
  /** False when the organization itself is gone. */
  orgExists: boolean;
  /** The Discord link that holds it, unlinked from Settings rather than revoked bare. */
  discordLinkId: string | null;
}

/** Every key held by someone outside the organization its label names (scripts/revoke-orphan-keys.mjs:
    keys left behind by members removed, or organizations deleted, before revokeOrgAccess existed). */
export function findOrphanKeys(
  holders: ReadonlyArray<{ userId: string; keys: readonly HeldKey[] }>,
  memberships: ReadonlyArray<{ orgId: string; userId: string }>,
  orgIds: ReadonlySet<string>,
  linkByKeyId: ReadonlyMap<string, string>,
): OrphanKey[] {
  const member = new Set(memberships.map((m) => `${m.orgId}\u0000${m.userId}`));
  const orphans: OrphanKey[] = [];
  for (const { userId, keys } of holders) {
    for (const key of keys) {
      if (!key.org || member.has(`${key.org}\u0000${userId}`)) continue;
      orphans.push({
        userId,
        keyId: key.id,
        org: key.org,
        orgExists: orgIds.has(key.org),
        discordLinkId: linkByKeyId.get(key.id) ?? null,
      });
    }
  }
  return orphans;
}

/** Takes away from each of `userIds` every key and Discord link they hold for `orgId`. */
export async function revokeOrgAccess(
  orgId: string,
  userIds: readonly string[],
  deps: RevokeDeps,
): Promise<RevokeOutcome> {
  const outcome: RevokeOutcome = { ok: true, keysRevoked: 0, discordUnlinked: 0, failedKeys: [], failedLinks: [] };
  const people = new Set(userIds);
  if (people.size === 0) return outcome;

  // Discord first: each link's key is revoked by its own unlink. A link that cannot be unlinked
  // keeps its key out of the plain revocation below, so its row never points at a dead key.
  const links = await deps.discordLinks().catch(() => null);
  const linkKeyIds = new Set<string>();
  if (links === null) {
    outcome.failedLinks.push("list");
  } else {
    for (const link of links) {
      linkKeyIds.add(link.apiKeyId);
      if (!people.has(link.createdById)) continue;
      if (await deps.unlinkDiscord(link.id).catch(() => false)) outcome.discordUnlinked += 1;
      else outcome.failedLinks.push(link.id);
    }
  }

  for (const userId of people) {
    const keys = await deps.listKeys(userId).catch(() => null);
    if (keys === null) {
      outcome.failedKeys.push(`list:${userId}`);
      continue;
    }
    for (const key of keysToRevoke(keys, orgId, linkKeyIds)) {
      if (await deps.revokeKey(key.id, userId).catch(() => false)) outcome.keysRevoked += 1;
      else outcome.failedKeys.push(key.id);
    }
  }

  outcome.ok = outcome.failedKeys.length === 0 && outcome.failedLinks.length === 0;
  return outcome;
}
