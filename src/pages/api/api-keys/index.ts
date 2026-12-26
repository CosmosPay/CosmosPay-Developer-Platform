import { requestSession } from "@/lib/request-session";
import {
  ApiStatus,
  jsonCreated,
  jsonError,
  jsonForbidden,
  jsonSuccess,
  jsonUnauthorized,
  parseJson,
} from "@/lib/http";
import { getMembership, orgOwnerPlanLimits } from "@/lib/organizations";
import { keepIfMember, type MintCheck } from "@/lib/member-access-server";
import { hasOrgPermission } from "@/lib/org-permissions";
import { atLimit } from "@/lib/plans";
import {
  createApiKeyBodySchema,
  type ApiKeyData,
  type ApiKeyListData,
} from "@/schemas/api-keys";

import {
  createApiKey,
  createConsumer,
  apisixErrorReason,
  apisixRouteId,
  createRoute,
  listUserApiKeys,
  parseApiKeyEnv,
  parseApiKeyRole,
  parseLabelString,
  parsePermissionsLabel,
  rotateApiKey,
  syncConsumerForwarder,
} from "@/utils/apisix";
import { isWalletProvisionedUser, WALLET_KEY_SCOPES } from "@/lib/wallet-provisioning";
import { safeNotify } from "@/lib/notifications";
import { geoLocate } from "@/lib/geo";
import type { APIRoute } from "astro";
import { COSMOS_API_URL, COSMOS_API_ENTRY } from "astro:env/server";

export const GET: APIRoute = async (ctx) => {
  const session = await requestSession(ctx.request.headers);

  if (!session) {
    return jsonUnauthorized("Session required");
  }

  // API keys are scoped per organization. The caller passes ?org=<id> to list a
  // single workspace's keys; without it we fall back to every key the user owns.
  const orgFilter = ctx.url.searchParams.get("org");
  if (orgFilter) {
    const membership = await getMembership(orgFilter, session.user.id).catch(() => null);
    if (!membership) {
      return jsonForbidden("You are not a member of this organization.");
    }
  }

  const routeId = apisixRouteId();
  const route = await createRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL)
    .catch((err: unknown) => ({ error: apisixErrorReason(err) }) as const);

  if ("error" in route) {
    console.error(`[apisix] Failed to sync route "${routeId}": ${route.error}`);
    return jsonError({
      message: "Failed to get route",
      code: 500,
      status: "internal_error"
    });
  }

  const consumer = await createConsumer(session.user.id).catch(err => {
    return null
  });

  if (!consumer) {
    return jsonError({
      message: "Failed to create consumer",
      code: 500,
      status: "internal_error"
    });
  }



  const userApiKeys = await listUserApiKeys(session.user.id).catch(err => {
    return null
  });

  if (!userApiKeys) {
    return jsonError({
      message: "Failed to get user API keys",
      code: 500,
      status: "internal_error"
    });
  }

  // Self-heal: make sure the consumer-level forwarder reflects the user's current keys, so
  // keys minted before this mechanism existed start forwarding their scopes/role/env to the
  // community server. No-op (no write) when the forwarder already matches.
  await syncConsumerForwarder(session.user.id).catch(() => null);

  const scopedKeys = orgFilter
    ? userApiKeys.filter((data: { value: { labels?: { org?: string } } }) => data.value.labels?.org === orgFilter)
    : userApiKeys;

  const apiKeys = scopedKeys.map((data: { value: { id: string; create_time: string; update_time: string; name?: string; desc?: string; labels?: { permissions?: string; role?: string; env?: string; org?: string } } }) => ({
    id: data.value.id,
    createdAt: data.value.create_time,
    updatedAt: data.value.update_time,
    permissions: parsePermissionsLabel(data.value.labels?.permissions),
    role: parseApiKeyRole(data.value.labels?.role),
    environment: parseApiKeyEnv(data.value.labels?.env),
    name: parseLabelString(data.value.name),
    description: parseLabelString(data.value.desc),
  }));



  return jsonSuccess<ApiKeyListData[]>({
    data: apiKeys,
    message: "API keys fetched successfully",
    status: ApiStatus.SUCCESS,
    code: 200
  });


};

/* A key minted while its creator was being removed from the organization is revoked at once
   (keepIfMember): removed answers what a non-member gets, an unreadable membership a 500. */
function mintRefused(check: Exclude<MintCheck, "member">): Response {
  return check === "removed"
    ? jsonForbidden("You are not a member of this organization.")
    : jsonError({ message: "Failed to confirm your membership; the key was not kept. Try again.", code: 500, status: "internal_error" });
}

export const POST: APIRoute = async (ctx) => {

  const session = await requestSession(ctx.request.headers);

  if (!session) {
    return jsonUnauthorized("Session required");
  }

  const body = await parseJson(ctx.request, createApiKeyBodySchema).catch(err => {
    return null
  });

  if (!body || !body.ok) {
    return body?.response ?? jsonError({
      message: "Invalid request",
      code: 400,
      status: "bad_request"
    });
  }

  // API keys belong to an organization: the caller must be a member of it, and must hold
  // the matching per-action permission (owners/admins implicitly have all). Production and
  // test keys are gated separately so a collaborator can be limited to test keys only.
  const orgId = body.data.org;
  const membership = await getMembership(orgId, session.user.id).catch(() => null);
  if (!membership) {
    return jsonForbidden("You are not a member of this organization.");
  }
  const keyResource = body.data.environment === "prod" ? "apiKeysLive" : "apiKeysTest";
  if (!hasOrgPermission(membership.role, membership.permissions, `${keyResource}:create`)) {
    return jsonForbidden("You don't have permission to create this kind of API key in this organization.");
  }

  // Plan restrictions (mock billing): production-key access + max API keys.
  // Keys belong to the ORGANIZATION, so the limits come from the org OWNER's plan
  // (per organization), not the acting user's account.
  const limits = await orgOwnerPlanLimits(orgId);
  if (body.data.environment === "prod" && !limits.allowLive) {
    return jsonForbidden("Your plan does not allow production (live) API keys. Upgrade to create one.");
  }
  const existingKeys = await listUserApiKeys(session.user.id).catch(() => []);
  const orgKeyCount = Array.isArray(existingKeys)
    ? existingKeys.filter((k: { value?: { labels?: { org?: string } } }) => k.value?.labels?.org === orgId).length
    : 0;
  if (atLimit(limits.maxApiKeys, orgKeyCount)) {
    // Cosmos-Wallet accounts can't mint *additional* keys; their dev + prod keys
    // are auto-provisioned at registration. Rather than fail at the limit, rotate
    // the org's existing key for this environment and return the fresh secret.
    const walletProvisioned = await isWalletProvisionedUser(session.user.id).catch(() => false);
    if (!walletProvisioned) {
      return jsonForbidden("You have reached your plan's API key limit for this organization. Upgrade to create more.");
    }
    const rotatable = (Array.isArray(existingKeys) ? existingKeys : []).filter(
      (k: { value?: { labels?: { org?: string; env?: string } } }) =>
        k.value?.labels?.org === orgId &&
        parseApiKeyEnv(k.value?.labels?.env) === body.data.environment,
    ) as Array<{ value: { id: string } }>;
    if (rotatable.length === 0) {
      return jsonForbidden("No existing API key to rotate for this environment. Upgrade to create more.");
    }
    // Rotate onto the CURRENT wallet scope set, not the labels the key was minted with.
    // These accounts cannot create additional keys, so a key minted before a scope
    // existed could never be granted it, and the rotate they are offered instead was
    // handing back the same limitation with a new secret.
    const rotated = await rotateApiKey(
      rotatable[0].value.id,
      session.user.id,
      body.data.environment,
      WALLET_KEY_SCOPES,
    ).catch(() => null);
    if (!rotated) {
      return jsonError({ message: "Failed to rotate API key", code: 500, status: "internal_error" });
    }
    const rotatedCheck = await keepIfMember(orgId, session.user.id, rotated.apiKeyId);
    if (rotatedCheck !== "member") return mintRefused(rotatedCheck);

    const rloc = await geoLocate(ctx.request.headers, ctx.clientAddress).catch(() => null);
    safeNotify({
      userId: session.user.id,
      type: "apikey.created",
      title: "API key rotated",
      message: rotated.name ? `Rotated “${rotated.name}”` : `Rotated key ${rotated.apiKeyId}`,
      origin: rloc?.origin ?? null,
      country: rloc?.country ?? null,
      region: rloc?.region ?? null,
      ipAddress: rloc?.ip ?? null,
      metadata: { id: rotated.apiKeyId, environment: rotated.environment, role: rotated.role, rotated: true, city: rloc?.city ?? null, publicIp: rloc?.publicIp ?? null, userAgent: rloc?.userAgent ?? null, local: rloc?.isLocal ?? false },
    });

    return jsonCreated<ApiKeyData>({
      data: {
        username: rotated.username,
        apiKey: rotated.apiKey,
        id: rotated.apiKeyId,
        createdAt: rotated.createdAt,
        updatedAt: rotated.updatedAt,
        permissions: rotated.permissions ?? [],
        role: (rotated.role as "admin" | "user") ?? "user",
        environment: rotated.environment ?? body.data.environment,
        name: rotated.name,
        description: rotated.description,
      },
      message: "API key limit reached for this Cosmos Pay Wallet account; your existing key was rotated and returned.",
    });
  }

  const routeId = apisixRouteId();
  const route = await createRoute(routeId, COSMOS_API_ENTRY, COSMOS_API_URL)
    .catch((err: unknown) => ({ error: apisixErrorReason(err) }) as const);

  if ("error" in route) {
    console.error(`[apisix] Failed to create route "${routeId}": ${route.error}`);
    return jsonError({
      message: "Failed to create route",
      code: 500,
      status: "internal_error"
    });
  }

  const consumer = await createConsumer(session.user.id).catch(err => {
    return null
  });

  if (!consumer) {
    return jsonError({
      message: "Failed to create consumer",
      code: 500,
      status: "internal_error"
    });
  }


  // The role is the server's, never the caller's: every dashboard key is `user` (see
  // src/lib/api-key-role.ts). A full-access key is one that lists every scope.
  const result = await createApiKey(
    session.user.id,
    body.data.environment,
    body.data.permissions ?? [],
    "user",
    body.data.name,
    body.data.description,
    orgId,
  ).catch(err => {
    return null
  });

  if (!result) {
    return jsonError({
      message: "Failed to create API key",
      code: 500,
      status: "internal_error"
    });
  }
  const mintCheck = await keepIfMember(orgId, session.user.id, result.id);
  if (mintCheck !== "member") return mintRefused(mintCheck);

  // Activity notification (best-effort): records origin + date of the action.
  const loc = await geoLocate(ctx.request.headers, ctx.clientAddress).catch(() => null);
  safeNotify({
    userId: session.user.id,
    type: "apikey.created",
    title: "API key created",
    message: result.name ? `Created “${result.name}”` : `Created key ${result.id}`,
    origin: loc?.origin ?? null,
    country: loc?.country ?? null,
    region: loc?.region ?? null,
    ipAddress: loc?.ip ?? null,
    metadata: { id: result.id, environment: body.data.environment, role: result.role, permissions: result.permissions, city: loc?.city ?? null, publicIp: loc?.publicIp ?? null, userAgent: loc?.userAgent ?? null, local: loc?.isLocal ?? false },
  });

  return jsonCreated<ApiKeyData>({
    data: {
      username: result.username,
      apiKey: result.apiKey,
      id: result.id,
      createdAt: result.createdAt,
      updatedAt: result.updatedAt,
      permissions: result.permissions ?? [],
      role: result.role as 'admin' | 'user' ?? 'user',
      environment: result.environment ?? body.data.environment,
      name: result.name,
      description: result.description,
    },
    message: "API key created successfully",
  });
};
