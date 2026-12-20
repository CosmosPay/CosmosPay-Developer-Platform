import { ApiStatus, jsonCreated, jsonError, jsonForbidden, parseJson } from "@/lib/http";
import { hasOrgPermission } from "@/lib/org-permissions";
import { cosmosCctp } from "@/lib/cosmos";
import { cctpTransferBodySchema } from "@/schemas/cctp";
import { cosmosErrorResponse, requireOrgMember } from "@/pages/api/cctp/_helpers";
import type { APIRoute } from "astro";

/* Build a USDC transfer out of Stellar: the unsigned router `exec` the source signs in its wallet,
   and the token that submits it. Nothing is stored. */
export const POST: APIRoute = async (ctx) => {
  const body = await parseJson(ctx.request, cctpTransferBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  const { org, environment, ...input } = body.data;
  const gate = await requireOrgMember(ctx.request, org);
  if (!gate.ok) return gate.response;
  if (!hasOrgPermission(gate.membership.role, gate.membership.permissions, "payments:create")) {
    return jsonForbidden("You don't have permission to move funds in this organization.");
  }
  try {
    const transfer = await cosmosCctp.create(gate.userId, environment, org, input);
    return jsonCreated({ data: transfer, message: "USDC transfer created successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
