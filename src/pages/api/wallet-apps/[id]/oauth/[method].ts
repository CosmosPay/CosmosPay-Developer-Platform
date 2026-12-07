import type { APIRoute } from "astro";
import { ApiStatus, jsonError, jsonSuccess, parseJson } from "@/lib/http";
import { cosmosWalletApps } from "@/lib/cosmos";
import { cosmosErrorResponse } from "@/lib/cosmos-proxy";
import { walletAppsAccess } from "@/lib/wallet-apps-access";
import { isOauthMethod, saveWalletAppOAuthClientBodySchema } from "@/schemas/wallet-apps";

/* The app's own Google or GitHub OAuth client (an app's users never sign in with Cosmos Pay's).
   The secret passes through to the Payments API, which hands it to the sign-in provider: it is
   never stored or logged here, and no read answers it. */
const badMethod = () => jsonError({ message: "The method must be google or github", code: 400, status: ApiStatus.BAD_REQUEST });

export const PUT: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url, "walletApps:edit");
  if ("response" in access) return access.response;
  const method = ctx.params.method ?? "";
  if (!isOauthMethod(method)) return badMethod();
  const body = await parseJson(ctx.request, saveWalletAppOAuthClientBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  try {
    const data = await cosmosWalletApps.saveOAuthClient(access.userId, access.org, ctx.params.id ?? "", method, body.data);
    return jsonSuccess({ data, message: "OAuth client saved successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};

/* Removes the client: the method stops being offered until a client is saved again. */
export const DELETE: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url, "walletApps:edit");
  if ("response" in access) return access.response;
  const method = ctx.params.method ?? "";
  if (!isOauthMethod(method)) return badMethod();
  try {
    const data = await cosmosWalletApps.removeOAuthClient(access.userId, access.org, ctx.params.id ?? "", method);
    return jsonSuccess({ data, message: "OAuth client removed successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
