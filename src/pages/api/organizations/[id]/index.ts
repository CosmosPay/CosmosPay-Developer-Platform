import { z } from "zod";
import { requestSession } from "@/lib/request-session";
import { jsonError, jsonForbidden, jsonNotFound, jsonSuccess, jsonUnauthorized, parseJson } from "@/lib/http";
import { canManageOrg, deleteOrg, getMembership, listForUser, listMembers, renameOrg } from "@/lib/organizations";
import { revokeMembersAccess } from "@/lib/member-access-server";
import { discordConfig } from "@/lib/discord-env";
import { storedDiscordLinks } from "@/lib/discord-links-store";
import { unlinkDiscordServer } from "@/lib/discord-unlink";
import type { APIRoute } from "astro";

const paramsSchema = z.object({ id: z.string().min(1) });
const renameSchema = z.object({ name: z.string().trim().min(1).max(60) });

/* GET /api/organizations/:id: a single org the user is a member of. */
export const GET: APIRoute = async (ctx) => {
  const session = await requestSession(ctx.request.headers);
  if (!session) return jsonUnauthorized("Session required");

  const params = paramsSchema.safeParse(ctx.params);
  if (!params.success) return jsonNotFound("Organization not found");

  const membership = await getMembership(params.data.id, session.user.id).catch(() => null);
  if (!membership) return jsonNotFound("Organization not found");

  return jsonSuccess({ data: { id: params.data.id, role: membership.role }, message: "Organization loaded" });
};

/* PATCH /api/organizations/:id: rename (org owner/admin). */
export const PATCH: APIRoute = async (ctx) => {
  const session = await requestSession(ctx.request.headers);
  if (!session) return jsonUnauthorized("Session required");

  const params = paramsSchema.safeParse(ctx.params);
  if (!params.success) return jsonNotFound("Organization not found");

  const membership = await getMembership(params.data.id, session.user.id).catch(() => null);
  if (!membership) return jsonNotFound("Organization not found");
  if (!canManageOrg(membership.role as never)) return jsonForbidden("You can't manage this organization");

  const body = await parseJson(ctx.request, renameSchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: "bad_request" });
  }

  const updated = await renameOrg(params.data.id, body.data.name).catch(() => null);
  if (!updated) return jsonError({ message: "Failed to update organization", code: 500, status: "internal_error" });
  return jsonSuccess({ data: { id: updated.id, name: updated.name }, message: "Organization updated" });
};

/* DELETE /api/organizations/:id: delete (org owner only). Its linked Discord servers are unlinked
   first (the bot told, their keys revoked: src/lib/discord-unlink.ts), since deleting the rows alone
   would leave the bot a live key nobody could revoke from here; a key that cannot be revoked keeps
   the organization, so the delete can be asked again. */
export const DELETE: APIRoute = async (ctx) => {
  const session = await requestSession(ctx.request.headers);
  if (!session) return jsonUnauthorized("Session required");

  const params = paramsSchema.safeParse(ctx.params);
  if (!params.success) return jsonNotFound("Organization not found");

  const membership = await getMembership(params.data.id, session.user.id).catch(() => null);
  if (!membership) return jsonNotFound("Organization not found");
  if (membership.role !== "owner") return jsonForbidden("Only the owner can delete this organization");

  // Every user must keep at least one organization.
  const myOrgs = await listForUser(session.user.id).catch(() => []);
  if (myOrgs.length <= 1) return jsonForbidden("You must keep at least one organization");

  const links = await storedDiscordLinks(params.data.id).catch(() => null);
  if (links === null) return jsonError({ message: "Failed to read the organization's Discord servers", code: 500, status: "internal_error" });
  if (links.length) {
    const config = discordConfig();
    for (const link of links) {
      if (!(await unlinkDiscordServer(link, config))) {
        return jsonError({ message: "Failed to revoke the API key of a linked Discord server. Try again.", code: 500, status: "internal_error" });
      }
    }
  }

  // Every member's API keys for this organization go with it (src/lib/member-access.ts): they
  // live on each member's own gateway consumer, labelled with the organization, and kept calling
  // the Payments API as it after its rows were gone. Fail closed, like the Discord links above.
  const members = await listMembers(params.data.id).catch(() => null);
  if (members === null) return jsonError({ message: "Failed to read the organization's members", code: 500, status: "internal_error" });
  const revoked = await revokeMembersAccess(params.data.id, members.map((m) => m.userId));
  if (!revoked.ok) {
    return jsonError({ message: "Failed to revoke the organization's API keys. Nothing was deleted; try again.", code: 502, status: "bad_gateway" });
  }

  const deleted = await deleteOrg(params.data.id).catch(() => null);
  if (!deleted) return jsonError({ message: "Failed to delete organization", code: 500, status: "internal_error" });
  return jsonSuccess({ data: null, message: "Organization deleted" });
};
