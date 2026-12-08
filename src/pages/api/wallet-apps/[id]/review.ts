import type { APIRoute } from "astro";
import { ApiStatus, jsonError, jsonSuccess, parseJson } from "@/lib/http";
import { cosmosWalletApps } from "@/lib/cosmos";
import { cosmosErrorResponse } from "@/lib/cosmos-proxy";
import { walletAppsAccess } from "@/lib/wallet-apps-access";
import { requestWalletAppReviewBodySchema } from "@/schemas/wallet-apps";

/* Asks Cosmos Pay to review a shared app: again after a refusal, or to change what a pending
   request says. An isolated app has no review, and an approved one has nothing to ask. */
export const POST: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url, "walletApps:edit");
  if ("response" in access) return access.response;
  const body = await parseJson(ctx.request, requestWalletAppReviewBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  try {
    const data = await cosmosWalletApps.requestReview(access.userId, access.org, ctx.params.id ?? "", body.data);
    return jsonSuccess({ data, message: "Review requested successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
