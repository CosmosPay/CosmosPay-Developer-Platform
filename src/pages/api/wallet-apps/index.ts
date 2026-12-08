import type { APIRoute } from "astro";
import { ApiStatus, jsonCreated, jsonError, jsonSuccess, parseJson } from "@/lib/http";
import { cosmosWalletApps } from "@/lib/cosmos";
import { cosmosErrorResponse } from "@/lib/cosmos-proxy";
import { walletAppsAccess } from "@/lib/wallet-apps-access";
import { createWalletAppBodySchema } from "@/schemas/wallet-apps";

/* The organization's wallet apps, newest first, disabled ones included. */
export const GET: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url);
  if ("response" in access) return access.response;
  try {
    const data = await cosmosWalletApps.list(access.userId, access.org);
    return jsonSuccess({ data, message: "Wallet apps fetched successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};

/* Registers an app; its id is what the app's pages send as `X-Cosmos-App`. */
export const POST: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url, "walletApps:create");
  if ("response" in access) return access.response;
  const body = await parseJson(ctx.request, createWalletAppBodySchema).catch(() => null);
  if (!body || !body.ok) {
    return body?.response ?? jsonError({ message: "Invalid request", code: 400, status: ApiStatus.BAD_REQUEST });
  }
  try {
    const data = await cosmosWalletApps.create(access.userId, access.org, body.data);
    return jsonCreated({ data, message: "Wallet app created successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
