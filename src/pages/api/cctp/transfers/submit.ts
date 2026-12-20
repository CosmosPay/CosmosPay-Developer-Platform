import { ApiStatus, jsonError, jsonForbidden, jsonSuccess, parseJson } from "@/lib/http";
import { hasOrgPermission } from "@/lib/org-permissions";
import { cosmosCctp } from "@/lib/cosmos";
import { cctpSubmitBodySchema } from "@/schemas/cctp";
import { cosmosErrorResponse, requireOrgMember } from "@/pages/api/cctp/_helpers";
import type { APIRoute } from "astro";

/* Send the transfer's signed transaction with its submit token: the Payments API checks it is the
   transaction it built, relays it and answers how the ledger took it. */
export const POST: APIRoute = async (ctx) => {
  const body = await parseJson(ctx.request, cctpSubmitBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  const { org, environment, xdr, submitToken } = body.data;
  const gate = await requireOrgMember(ctx.request, org);
  if (!gate.ok) return gate.response;
  if (!hasOrgPermission(gate.membership.role, gate.membership.permissions, "payments:create")) {
    return jsonForbidden("You don't have permission to move funds in this organization.");
  }
  try {
    const outcome = await cosmosCctp.submit(gate.userId, environment, org, { xdr, submitToken });
    return jsonSuccess({ data: outcome, message: outcome.status === "SUCCESS" ? "USDC transfer submitted" : "USDC transfer not applied" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
