import { jsonNotFound, jsonSuccess } from "@/lib/http";
import { cosmosCctp } from "@/lib/cosmos";
import { isStellarTxHash } from "@/lib/cctp";
import { cosmosErrorResponse, envFromQuery, requireOrgMember } from "@/pages/api/cctp/_helpers";
import type { APIRoute } from "astro";

/* How a USDC transfer stands, by its Stellar transaction hash: burned, attested, minted. */
export const GET: APIRoute = async (ctx) => {
  const hash = ctx.params.hash;
  if (!hash || !isStellarTxHash(hash)) return jsonNotFound("USDC transfer not found");
  const gate = await requireOrgMember(ctx.request, ctx.url.searchParams.get("org"));
  if (!gate.ok) return gate.response;
  try {
    const status = await cosmosCctp.status(gate.userId, envFromQuery(ctx.url), gate.org, hash.toLowerCase());
    return jsonSuccess({ data: status, message: "USDC transfer fetched successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
