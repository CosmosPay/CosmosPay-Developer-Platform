import { ApiStatus, jsonError, jsonSuccess, parseJson } from "@/lib/http";
import { cosmosCctp } from "@/lib/cosmos";
import { cctpQuoteBodySchema } from "@/schemas/cctp";
import { cosmosErrorResponse, requireOrgMember } from "@/pages/api/cctp/_helpers";
import type { APIRoute } from "astro";

/* What a USDC transfer out of Stellar burns, what the bridge may take and what arrives. */
export const POST: APIRoute = async (ctx) => {
  const body = await parseJson(ctx.request, cctpQuoteBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  const { org, environment, ...input } = body.data;
  const gate = await requireOrgMember(ctx.request, org);
  if (!gate.ok) return gate.response;
  try {
    const quote = await cosmosCctp.quote(gate.userId, environment, org, input);
    return jsonSuccess({ data: quote, message: "USDC transfer quoted successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
