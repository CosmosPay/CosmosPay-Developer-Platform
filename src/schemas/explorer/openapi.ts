/* OpenAPI registration for the Cosmos Explorer's account read (src/pages/api/explorer/account.ts;
   auto-loaded by src/lib/openapi/auto-load.ts).

   Server to server: the explorer's server calls it with its user's Authentik access token, no
   cookie and no CORS. Its JSON is the explorer's contract, NOT the API's `{ data, code, status,
   message }` envelope, so every response here is documented as it is sent: the account object on
   200 and `{ "error": "<code>" }` otherwise. */
import { registerRoutes } from "@/lib/openapi/route-helpers";
import { z } from "@/lib/openapi/zod";
import { EXPLORER_NETWORK_IDS, type ExplorerNetworkId } from "@/lib/explorer/networks";

const TAG = "Explorer";
const explorerNetwork = z.enum(EXPLORER_NETWORK_IDS as unknown as [ExplorerNetworkId, ...ExplorerNetworkId[]]);

const organizationSchema = z
  .object({
    id: z.string().openapi({ example: "clx9z8a1b0000org01234abcd" }),
    name: z.string().openapi({ example: "Northwind Traders" }),
  })
  .openapi("ExplorerOrganization", { description: "An organization the caller owns or is a member of, any role." });

const walletSchema = z
  .object({
    chain: z.string().openapi({ example: "stellar", description: "The network as this platform stores it (any network a payment link settles on)." }),
    network: explorerNetwork.nullable().openapi({ example: "stellar", description: "The explorer's network id: the mainnet's (an organization wallet records no test network); null on a network the explorer does not index." }),
    address: z.string().openapi({ example: "GCKFBEIYV2U22IO2BJ4KVJOIP7XPWQGQFKKWXR6DOSJBV7STMAQSMTGG", description: "As the network writes it; hex addresses lower-cased." }),
    label: z.string().nullable().openapi({ example: "Treasury" }),
    source: z.literal("organization"),
    organizationId: z.string().openapi({ example: "clx9z8a1b0000org01234abcd" }),
  })
  .openapi("ExplorerWallet", { description: "A wallet one of the caller's organizations receives payments in." });

const paymentSchema = z
  .object({
    id: z.string().openapi({ example: "pi_01JD7Q2X3Y4Z5A6B7C8D9E0F1G" }),
    organizationId: z.string().nullable().openapi({ example: "clx9z8a1b0000org01234abcd", description: "The caller's organization whose wallet receives it; null when none of their organizations' wallets does (a link made with an API key to another address)." }),
    product: z
      .object({ id: z.string().openapi({ example: "prod_01JD7Q2X3Y" }), name: z.string().openapi({ example: "Pro plan (monthly)" }) })
      .nullable()
      .openapi({ description: "The one product whose name is the link's message (what the dashboard's sell action writes there); null otherwise." }),
    kind: z.enum(["payment-link", "transaction"]).openapi({ example: "payment-link", description: "`payment-link`: a link any wallet pays. `transaction`: a Stellar transaction built for a known payer." }),
    network: explorerNetwork.nullable().openapi({ example: "stellar-testnet", description: "Where it settles, as the explorer's network id (mainnet or test network); null on a network the explorer does not index." }),
    txHash: z.string().nullable().openapi({ example: null, description: "The settling transaction in its chain's own form; null until there is one." }),
    amount: z.string().nullable().openapi({ example: "25.50", description: "Decimal string in the asset's units; null for a link whose payer types the amount." }),
    asset: z.string().nullable().openapi({ example: "USDC", description: "The asset's code (the network's coin for a native payment)." }),
    status: z.string().openapi({ example: "succeeded", description: "The Payments API's status, lower-cased: pending, submitted, succeeded, failed, cancelled or expired." }),
    createdAt: z.string().openapi({ example: "2026-12-03T14:20:00.000Z", description: "ISO 8601." }),
  })
  .openapi("ExplorerPayment", { description: "A charge of the caller's own Payments API account, mainnet or sandbox." });

const accountSchema = z
  .object({
    organizations: z.array(organizationSchema),
    wallets: z.array(walletSchema),
    payments: z.array(paymentSchema).openapi({ description: "The latest 50, newest first, across mainnet and the sandbox." }),
    partial: z.literal(true).optional().openapi({ description: "Present when a source (the Payments API, mainnet or sandbox, or the wallets) could not be read in time: the lists may be incomplete." }),
  })
  .openapi("ExplorerAccount", {
    description: "The caller's organizations, their wallets and their latest charges. Empty lists when the token's subject has no account here.",
  });

const errorBody = (code: string, description: string) => ({
  description,
  content: {
    "application/json": {
      schema: z.object({ error: z.literal(code) }).openapi({ example: { error: code } }),
    },
  },
});

registerRoutes([
  {
    method: "get",
    path: "/api/explorer/account",
    tags: [TAG],
    summary: "Read the explorer user's organizations, wallets and charges",
    description: [
      "Called by the Cosmos Explorer's server, never a browser (no CORS, no cookie), with the person's Authentik access token issued to the explorer's own client.",
      "The token must be RS256, signed by a key of the issuer's JWKS, with `iss` the configured issuer, `aud` the explorer's client id, an unexpired `exp` (30 seconds of leeway) and a `sub` that is an Authentik user UUID.",
      "The caller is the account whose Authentik sign-in (`ak`) has that `sub` as its account id: never matched by email.",
      "Answers only the caller's own data, with `Cache-Control: no-store`, in the explorer's contract rather than the API's envelope.",
    ].join(" "),
    security: [{ explorerToken: [] }],
    responses: {
      200: {
        description: "The caller's organizations, wallets and latest charges",
        content: { "application/json": { schema: accountSchema } },
      },
      401: errorBody("invalid_token", "The token is missing or fails any check (which one is never said)"),
      429: errorBody("rate_limited", "Too many calls from this address, or for this person; retry after the Retry-After header"),
      500: errorBody("internal_error", "The account could not be read"),
      503: {
        description: "`explorer_link_disabled`: EXPLORER_OIDC_ISSUER or EXPLORER_OIDC_CLIENT_ID is not set. `explorer_auth_unavailable`: Authentik's discovery document or keys could not be read.",
        content: {
          "application/json": {
            schema: z.object({ error: z.enum(["explorer_link_disabled", "explorer_auth_unavailable"]) }).openapi({ example: { error: "explorer_link_disabled" } }),
          },
        },
      },
    },
  },
]);
