/* revoke-orphan-keys.mjs: find, and on request revoke, the API keys whose holder is no longer a
   member of the organization the key's label names.

   WHY IT EXISTS. Until removing a member and deleting an organization revoked the keys that went
   with them (src/lib/member-access.ts), both only deleted database rows: the keys stayed on each
   member's gateway consumer, labelled with the organization, and kept calling the Payments API as
   it. The routes now revoke them; this finds the ones left behind before that.

   WHAT IT DOES. Reads every platform consumer on the gateway (`cosmos_<userId>`; the community
   server's `cosmos_wallet_*` consumers are not this platform's and are skipped), every key on each,
   and the memberships, organizations and Discord links in the database, then prints each orphan:
   who holds it, the key, its organization (and whether that organization still exists), its name.

   - Without `--revoke` it changes nothing (a dry run).
   - With `--revoke` it deletes each orphan key from the gateway, except a key a Discord link holds:
     that one is listed for an unlink from the organization's Settings (or by deleting the link
     row's organization), which also tells the bot. A key APISIX refuses to delete is reported and
     the script exits 1.

   The consumer's forwarder map keeps the revoked key's entry until that person's keys are next
   listed or changed; the entry is inert, since no request authenticates with a deleted key.

   Run:  npm run keys:orphans [-- --revoke]
   Needs DATABASE_URL, APISIX_URL and APISIX_ADMIN_KEY (read from .env) and a generated Prisma
   client (`npm run db:generate`). */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { findOrphanKeys } from "@/lib/member-access";
// The same client and driver adapter src/lib/prisma.ts builds, minus astro:env. The generated
// client lives outside src/, where the `@/` alias does not reach (as in export-wallet-data.mjs).
import { PrismaClient } from "../generated/prisma/client.ts";

const KEY_PREFIX = "cosmos_";
const CS_CONSUMER_PREFIX = "cosmos_wallet_";
const revoke = process.argv.includes("--revoke");

const base = (process.env.APISIX_URL || "").replace(/\/+$/, "");
const adminKey = process.env.APISIX_ADMIN_KEY || "";
if (!process.env.DATABASE_URL || !base || !adminKey) {
  console.error("DATABASE_URL, APISIX_URL and APISIX_ADMIN_KEY must be set (checked the environment and .env).");
  process.exit(1);
}

async function admin(method, path) {
  const res = await fetch(`${base}${path}`, { method, headers: { "X-API-KEY": adminKey } });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`APISIX ${method} ${path}: ${res.status} ${text}`), { status: res.status });
  return text ? JSON.parse(text) : null;
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

try {
  const consumers = (await admin("GET", "/consumers"))?.list ?? [];
  const holders = [];
  const names = new Map();
  for (const item of consumers) {
    const username = item?.value?.username;
    if (typeof username !== "string" || !username.startsWith(KEY_PREFIX) || username.startsWith(CS_CONSUMER_PREFIX)) continue;
    // A consumer with no keys answers 404 ("Key not found") here: nothing to check.
    const credentials = await admin("GET", `/consumers/${encodeURIComponent(username)}/credentials`).then(
      (body) => body?.list ?? [],
      (err) => {
        if (err.status === 404) return [];
        throw err;
      },
    );
    const keys = [];
    for (const credential of credentials) {
      const id = credential?.value?.id;
      if (typeof id !== "string" || !id) continue;
      const org = credential.value.labels?.org;
      keys.push({ id, org: typeof org === "string" && org ? org : null });
      names.set(id, `${credential.value.name ?? ""} [${credential.value.labels?.env ?? "?"}]`.trim());
    }
    holders.push({ userId: username.slice(KEY_PREFIX.length), keys });
  }

  const [memberships, orgs, links] = await Promise.all([
    prisma.organizationMember.findMany({ select: { orgId: true, userId: true } }),
    prisma.organization.findMany({ select: { id: true } }),
    prisma.discordLink.findMany({ select: { id: true, apiKeyId: true } }),
  ]);
  const linkByKeyId = new Map(
    links.map((l) => [l.apiKeyId.startsWith(KEY_PREFIX) ? l.apiKeyId : `${KEY_PREFIX}${l.apiKeyId}`, l.id]),
  );

  const orphans = findOrphanKeys(holders, memberships, new Set(orgs.map((o) => o.id)), linkByKeyId);
  const keyCount = holders.reduce((n, h) => n + h.keys.length, 0);
  console.log(`${holders.length} consumers, ${keyCount} keys, ${orphans.length} held outside their organization.`);
  for (const o of orphans) {
    const where = o.orgExists ? `org ${o.org}` : `org ${o.org} (deleted)`;
    const link = o.discordLinkId ? `, Discord link ${o.discordLinkId}` : "";
    console.log(`- user ${o.userId}: key ${o.keyId} ${names.get(o.keyId) ?? ""} for ${where}${link}`);
  }

  if (!revoke) {
    if (orphans.length) console.log("Dry run: nothing changed. Run again with --revoke to revoke them.");
    process.exitCode = 0;
  } else {
    let failed = 0;
    for (const o of orphans) {
      if (o.discordLinkId) {
        console.log(`  skipped ${o.keyId}: unlink Discord link ${o.discordLinkId} from its organization's Settings instead.`);
        continue;
      }
      try {
        await admin("DELETE", `/consumers/${encodeURIComponent(KEY_PREFIX + o.userId)}/credentials/${encodeURIComponent(o.keyId)}`);
        console.log(`  revoked ${o.keyId}`);
      } catch (err) {
        if (err.status === 404) {
          console.log(`  ${o.keyId} was already gone`);
          continue;
        }
        failed += 1;
        console.error(`  FAILED ${o.keyId}: ${err.message}`);
      }
    }
    process.exitCode = failed ? 1 : 0;
  }
} catch (err) {
  console.error(err?.message ?? err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
