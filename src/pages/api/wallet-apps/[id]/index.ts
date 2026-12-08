import type { APIRoute } from "astro";
import { ApiStatus, jsonError, jsonSuccess, parseJson } from "@/lib/http";
import { cosmosWalletApps } from "@/lib/cosmos";
import { cosmosErrorResponse } from "@/lib/cosmos-proxy";
import { walletAppsAccess } from "@/lib/wallet-apps-access";
import { updateWalletAppBodySchema } from "@/schemas/wallet-apps";

/* One app, with how many users ever signed in and how many did in the last 30 days. */
export const GET: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url);
  if ("response" in access) return access.response;
  try {
    const data = await cosmosWalletApps.get(access.userId, access.org, ctx.params.id ?? "");
    return jsonSuccess({ data, message: "Wallet app fetched successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};

/* Name, logo, origins, return URLs, methods or status. Disabling is the off switch that keeps
   the app's users and their backups; DELETE below is the one that does not. */
export const PATCH: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url, "walletApps:edit");
  if ("response" in access) return access.response;
  const body = await parseJson(ctx.request, updateWalletAppBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  try {
    const data = await cosmosWalletApps.update(access.userId, access.org, ctx.params.id ?? "", body.data);
    return jsonSuccess({ data, message: "Wallet app updated successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};

/* Deletes the app for good. In an isolated app its users' accounts and the cloud backups of
   their wallets go with it (the wallets stay on their devices); a shared app's users keep their
   Cosmos Pay Wallet. */
export const DELETE: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url, "walletApps:delete");
  if ("response" in access) return access.response;
  try {
    const data = await cosmosWalletApps.remove(access.userId, access.org, ctx.params.id ?? "");
    return jsonSuccess({ data, message: "Wallet app deleted successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
