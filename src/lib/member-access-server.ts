/* The gateway and database half of src/lib/member-access.ts: the deps revokeOrgAccess runs on.
   Server-only (APISIX admin, Prisma, the Discord bot). */
import { discordConfig } from "@/lib/discord-env";
import { storedDiscordLinks, type StoredDiscordLink } from "@/lib/discord-links-store";
import { unlinkDiscordServer } from "@/lib/discord-unlink";
import { revokeOrgAccess, type RevokeOutcome } from "@/lib/member-access";
import { apiKeyPresence, deleteApiKey, keyPrefix, listUserApiKeysOrNull } from "@/utils/apisix";

const withPrefix = (id: string) => (id.startsWith(keyPrefix) ? id : `${keyPrefix}${id}`);

/** Takes away every API key and Discord link `userIds` hold for `orgId`, logging what stays. */
export async function revokeMembersAccess(orgId: string, userIds: readonly string[]): Promise<RevokeOutcome> {
  const links = new Map<string, StoredDiscordLink>();
  const config = discordConfig();

  const outcome = await revokeOrgAccess(orgId, userIds, {
    listKeys: async (userId) => {
      const credentials = await listUserApiKeysOrNull(userId);
      if (credentials === null) return null;
      return credentials.flatMap((credential) => {
        const id = credential.value?.id;
        if (typeof id !== "string" || !id) return [];
        const org = credential.value?.labels?.org;
        return [{ id: withPrefix(id), org: typeof org === "string" && org ? org : null }];
      });
    },
    revokeKey: async (keyId, userId) => {
      if (await deleteApiKey(keyId, userId).catch(() => null)) return true;
      // A key someone else revoked a moment ago is gone too.
      return (await apiKeyPresence(keyId, userId).catch(() => "unknown")) === "absent";
    },
    discordLinks: async () => {
      const stored = await storedDiscordLinks(orgId).catch(() => null);
      if (stored === null) return null;
      for (const link of stored) links.set(link.id, link);
      return stored.map((link) => ({ id: link.id, createdById: link.createdById, apiKeyId: withPrefix(link.apiKeyId) }));
    },
    unlinkDiscord: async (linkId) => {
      const link = links.get(linkId);
      return link ? unlinkDiscordServer(link, config) : false;
    },
  });

  if (!outcome.ok) {
    console.error(
      `[members] org ${orgId}: access still held after revocation (keys: ${outcome.failedKeys.join(", ") || "none"}; ` +
        `Discord links: ${outcome.failedLinks.join(", ") || "none"})`,
    );
  }
  return outcome;
}
