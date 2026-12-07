import type { APIRoute } from "astro";
import { jsonSuccess } from "@/lib/http";
import { cosmosWalletApps } from "@/lib/cosmos";
import { cosmosErrorResponse } from "@/lib/cosmos-proxy";
import { walletAppsAccess } from "@/lib/wallet-apps-access";

/* The app's signing keys, the active one first: public halves only (their `kid`), never a seed. */
export const GET: APIRoute = async (ctx) => {
  const access = await walletAppsAccess(ctx.request, ctx.url);
  if ("response" in access) return access.response;
  try {
    const data = await cosmosWalletApps.keys(access.userId, access.org, ctx.params.id ?? "");
    return jsonSuccess({ data, message: "Wallet app keys fetched successfully" });
  } catch (err) {
    return cosmosErrorResponse(err);
  }
};
