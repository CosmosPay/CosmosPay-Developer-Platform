/* Who may reach an organization's wallet apps from the dashboard.

   The community server scopes the registry by `X-Consumer-Org`, which this platform sends on its
   server-to-server call, so the organization must be one the signed-in account belongs to:
   any member reads, and changing an app needs the organization's `walletApps:*` permission
   (owners and admins hold every permission). */
import { getUserId } from "@/lib/cosmos-proxy";
import { ApiStatus, jsonError, jsonForbidden } from "@/lib/http";
import { getMembership } from "@/lib/organizations";
import { hasOrgPermission } from "@/lib/org-permissions";

export type WalletAppsAccess = { userId: string; org: string } | { response: Response };

export async function walletAppsAccess(request: Request, url: URL, permission?: string): Promise<WalletAppsAccess> {
  const auth = await getUserId(request);
  if ("response" in auth) return auth;
  const org = url.searchParams.get("org");
  if (!org) return { response: jsonError({ message: "An organization is required", code: 400, status: ApiStatus.BAD_REQUEST }) };
  const membership = await getMembership(org, auth.userId).catch(() => null);
  if (!membership) return { response: jsonForbidden("You are not a member of this organization.") };
  if (permission && !hasOrgPermission(membership.role, membership.permissions, permission)) {
    return { response: jsonForbidden("You don't have permission to perform this action in this organization.") };
  }
  return { userId: auth.userId, org };
}
