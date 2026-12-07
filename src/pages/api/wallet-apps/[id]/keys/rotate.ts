import type { APIRoute } from "astro";
import { ApiStatus, jsonError, jsonSuccess, parseJson } from "@/lib/http";
import { cosmosWalletApps } from "@/lib/cosmos";
import { cosmosErrorResponse } from "@/lib/cosmos-proxy";
import { walletAppsAccess } from "@/lib/wallet-apps-access";
import { rotateWalletAppKeyBodySchema } from "@/schemas/wallet-apps";

/* A new signing key for the app. The previous one keeps verifying the tokens it signed until they
   expire, unless `revokePrevious` drops it at once (a leaked key): then every token it signed
   stops verifying. */
export const POST: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url, "walletApps:edit");
  if ("response" in access) return access.response;
  const body = await parseJson(ctx.request, rotateWalletAppKeyBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  try {
    const data = await cosmosWalletApps.rotateKey(access.userId, access.org, ctx.params.id ?? "", body.data);
    return jsonSuccess({ data, message: "Wallet app key rotated successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
