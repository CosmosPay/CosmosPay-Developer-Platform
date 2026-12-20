import { jsonSuccess } from "@/lib/http";
import { cosmosCctp } from "@/lib/cosmos";
import { cosmosErrorResponse, envFromQuery, requireOrgMember } from "@/pages/api/cctp/_helpers";
import type { APIRoute } from "astro";

/* The networks USDC reaches from Stellar through the USDC bridge (empty, with `available: false`,
   in the sandbox). */
export const GET: APIRoute = async (ctx) => {
  const gate = await requireOrgMember(ctx.request, ctx.url.searchParams.get("org"));
  if (!gate.ok) return gate.response;
  try {
    const routes = await cosmosCctp.routes(gate.userId, envFromQuery(ctx.url), gate.org);
    return jsonSuccess({ data: routes, message: "USDC bridge routes fetched successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
