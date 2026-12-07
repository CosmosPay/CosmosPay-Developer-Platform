/* API-key scopes for the Cosmos Payments API: a permission system INDEPENDENT
   from the dashboard's own org-permissions. These map 1:1 to the actions the
   community server enforces (@RequirePermissions), e.g. `payments:write`.
   Presented as a resource × action matrix in the API-key modal. */

/* Every resource the gateway enforces today. The list was six for a long time
   while the server had grown to ten, and a resource missing here is a scope the
   dashboard cannot grant at all; the matrix IS the picker, so every key minted
   from this dashboard (and every wallet-provisioned key, see
   wallet-provisioning.ts) is refused with `insufficient_scope` on whatever it
   leaves out. Keep this in step with the server's @RequirePermissions
   decorators; `pollar` left with the server's Pollar bridge. `plugins` is
   /v1/plugins: `plugins:read` lists plugins and runs their queries,
   `plugins:write` installs them and runs their commands. `wallet-apps` is
   /v1/wallet-apps (the dashboard's Auth): `wallet-apps:read` lists the apps and their
   users, `wallet-apps:write` registers and changes them. */
export const COSMOS_RESOURCES = [
  "payments",
  "swaps",
  "liquidity",
  "webhooks",
  "products",
  "customers",
  "kyc",
  "onramp",
  "offramp",
  "activity",
  "plugins",
  "wallet-apps",
] as const;
export const COSMOS_ACTIONS = ["read", "write"] as const;

export type CosmosResource = (typeof COSMOS_RESOURCES)[number];
export type CosmosAction = (typeof COSMOS_ACTIONS)[number];

export const cosmosScopeKey = (resource: string, action: string) => `${resource}:${action}`;

/* The full catalog (`payments:read`, `payments:write`, …). */
export const COSMOS_SCOPES: string[] = COSMOS_RESOURCES.flatMap((r) =>
  COSMOS_ACTIONS.map((a) => cosmosScopeKey(r, a)),
);
