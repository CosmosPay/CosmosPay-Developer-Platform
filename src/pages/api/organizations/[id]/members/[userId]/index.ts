import { z } from "zod";
import { requestSession } from "@/lib/request-session";
import { jsonError, jsonForbidden, jsonNotFound, jsonSuccess, jsonUnauthorized, parseJson } from "@/lib/http";
import { canManageOrg, getMembership, removeMember, updateMember } from "@/lib/organizations";
import { sanitizePermissions } from "@/lib/org-permissions";
import { revokeMembersAccess } from "@/lib/member-access-server";
import type { APIRoute } from "astro";

const paramsSchema = z.object({ id: z.string().min(1), userId: z.string().min(1) });

const patchBodySchema = z.object({
  role: z.enum(["admin", "member"]).optional(),
  permissions: z.array(z.string()).optional(),
});

/* PATCH /api/organizations/:id/members/:userId: update a member's role + per-action
   permissions (owner/admin only; the owner can't be changed). */
export const PATCH: APIRoute = async (ctx) => {
  const session = await requestSession(ctx.request.headers);
  if (!session) return jsonUnauthorized("Session required");

  const params = paramsSchema.safeParse(ctx.params);
  if (!params.success) return jsonNotFound("Member not found");
  const { id, userId } = params.data;

  const membership = await getMembership(id, session.user.id).catch(() => null);
  if (!membership) return jsonNotFound("Organization not found");
  if (!canManageOrg(membership.role as never)) return jsonForbidden("You can't manage this organization");

  const target = await getMembership(id, userId).catch(() => null);
  if (!target) return jsonNotFound("Member not found");
  if (target.role === "owner") return jsonForbidden("The organization owner can't be changed");

  const body = await parseJson(ctx.request, patchBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: "bad_request" });
  }

  const data: { role?: "admin" | "member"; permissions?: string[] } = {};
  if (body.data.role !== undefined) data.role = body.data.role;
  if (body.data.permissions !== undefined) data.permissions = sanitizePermissions(body.data.permissions);

  const updated = await updateMember(id, userId, data).catch(() => null);
  if (!updated) return jsonError({ message: "Failed to update member", code: 500, status: "internal_error" });
  return jsonSuccess({ data: { userId, role: updated.role, permissions: updated.permissions }, message: "Member updated" });
};

/* DELETE /api/organizations/:id/members/:userId: remove a member (owner/admin; never the owner).

   The member's API keys for this organization and the Discord servers they linked to it go with
   them (src/lib/member-access.ts): their keys live on their own gateway consumer and kept calling
   the Payments API as the organization after the membership row was gone. Fail closed: when any
   of it cannot be revoked the member stays, so the removal can be asked again. A second pass after
   the row is deleted catches a key minted while the first one ran, and the routes that mint a key
   or a Discord link read the membership again afterwards and revoke what a former member got
   (keepIfMember in src/lib/member-access-server.ts), so a key minted after this pass goes too. */
export const DELETE: APIRoute = async (ctx) => {
  const session = await requestSession(ctx.request.headers);
  if (!session) return jsonUnauthorized("Session required");

  const params = paramsSchema.safeParse(ctx.params);
  if (!params.success) return jsonNotFound("Member not found");
  const { id, userId } = params.data;

  const membership = await getMembership(id, session.user.id).catch(() => null);
  if (!membership) return jsonNotFound("Organization not found");
  if (!canManageOrg(membership.role as never)) return jsonForbidden("You can't manage this organization");

  const target = await getMembership(id, userId).catch(() => null);
  if (!target) return jsonNotFound("Member not found");
  if (target.role === "owner") return jsonForbidden("The organization owner can't be removed");

  const revoked = await revokeMembersAccess(id, [userId]);
  if (!revoked.ok) {
    return jsonError({
      message: "Failed to revoke the member's API keys or Discord links. The member was not removed; try again.",
      code: 502,
      status: "bad_gateway",
    });
  }

  const removed = await removeMember(id, userId).catch(() => null);
  if (!removed) return jsonError({ message: "Failed to remove member", code: 500, status: "internal_error" });

  const late = await revokeMembersAccess(id, [userId]);
  return jsonSuccess({
    data: {
      keysRevoked: revoked.keysRevoked + late.keysRevoked,
      discordUnlinked: revoked.discordUnlinked + late.discordUnlinked,
    },
    message: "Member removed",
  });
};
