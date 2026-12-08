import type { APIRoute } from "astro";
import { jsonSuccess } from "@/lib/http";
import { cosmosWalletApps } from "@/lib/cosmos";
import { cosmosErrorResponse } from "@/lib/cosmos-proxy";
import { walletAppsAccess } from "@/lib/wallet-apps-access";

/* The people who signed in to an app, most recently seen first (`take` up to 100). */
export const GET: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url);
  if ("response" in access) return access.response;
  const take = Math.min(Math.max(Number(ctx.url.searchParams.get("take")) || 50, 1), 100);
  const skip = Math.max(Number(ctx.url.searchParams.get("skip")) || 0, 0);
  try {
    const data = await cosmosWalletApps.users(access.userId, access.org, ctx.params.id ?? "", { take, skip });
    return jsonSuccess({ data, message: "Wallet app users fetched successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
