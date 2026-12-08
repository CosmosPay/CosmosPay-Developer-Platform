/* Mock mode's GET /api/explorer/account (src/pages/api/explorer/account.ts): the sample account's
   organizations, their wallets and the latest charges of both environments, built by the same
   mapping as the real route (src/lib/explorer/account.ts), in the explorer's contract (not the
   envelope), with `Cache-Control: no-store`. Mock mode runs only on the dev server and has no
   Authentik: any request is the sample account, so a local explorer can be built against it. */
import { route, type MockRoute } from "@/lib/mock/http";
import { mockExplorerOrgs } from "@/lib/mock/handlers/platform";
import { mockPaymentIntents, mockProducts } from "@/lib/mock/handlers/payments";
import { buildExplorerAccount } from "@/lib/explorer/account";

export const routes: MockRoute[] = [
  route("GET", "/api/explorer/account", () => {
    const orgs = mockExplorerOrgs();
    const account = buildExplorerAccount({
      organizations: orgs,
      wallets: orgs.flatMap((o) => o.wallets),
      sources: (["prod", "dev"] as const).map((env) => ({ intents: mockPaymentIntents(env), products: mockProducts(env) })),
      partial: false,
    });
    return new Response(JSON.stringify(account), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }),
];
