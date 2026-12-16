/* OpenAPI registration for the wallet-app proxy (src/pages/api/wallet-apps/**).

   A wallet app is an organization's own product signing its users in with the wallet sign-in
   (Google, GitHub, an email code...) into a non-custodial wallet. Its `id` is public: the app's
   pages send it as `X-Cosmos-App` to the community server's sign-in routes, which accept them
   only from the app's `allowedOrigins`. A `shared` app needs Cosmos Pay's approval before it
   signs anyone in; every app signs its identity tokens with keys of its own, and signs its users
   in with Cosmos Pay's Google and GitHub unless it saves an OAuth client of its own. */
import { errors, jsonCreated, jsonOk, registerRoutes, sessionSecurity } from '@/lib/openapi/route-helpers';
import { z } from '@/lib/openapi/zod';
import {
  WALLET_APP_CHAINS,
  WALLET_APP_METHODS,
  WALLET_APP_MODES,
  WALLET_APP_OAUTH_METHODS,
  WALLET_APP_REVIEWS,
  WALLET_APP_STATUSES,
  createWalletAppBodySchema,
  requestWalletAppReviewBodySchema,
  rotateWalletAppKeyBodySchema,
  saveWalletAppOAuthClientBodySchema,
  updateWalletAppBodySchema,
  type WalletAppChain,
} from '@/schemas/wallet-apps';
import { jsonBody, pathParam, requiredOrgQuery, skipQuery, takeQuery } from '@/schemas/shared/openapi-params';

const TAG = 'Wallet apps';

const walletAppReviewSchema = z
  .object({
    status: z.enum(WALLET_APP_REVIEWS).openapi({ example: 'pending' }),
    request: z.string().nullable().openapi({
      example: 'A loyalty program: members sign in with the wallet they already use to collect rewards.',
      description: 'What the developer said the app is and why it needs the person\'s own wallet.',
    }),
    note: z.string().nullable().openapi({ example: null, description: "Cosmos Pay's reason, on a refusal." }),
    reviewedAt: z.string().nullable().openapi({ example: null }),
  })
  .openapi('WalletAppReview', { description: "Cosmos Pay's review of a shared app. Until it is approved, its sign-in is refused." });

const walletAppKeySchema = z
  .object({
    kid: z.string().openapi({
      example: 'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
      description: 'The key\'s RFC 7638 thumbprint: the `kid` in the header of the tokens it signs.',
    }),
    status: z.enum(['active', 'retired']).openapi({ example: 'active' }),
    createdAt: z.string().openapi({ example: '2026-12-06T20:00:00.000Z' }),
    retiredAt: z.string().nullable().openapi({ example: null }),
  })
  .openapi('WalletAppKey', { description: 'One of the app\'s signing keys. Its private half never leaves the Payments API.' });

const walletAppKeyListSchema = z
  .object({ data: z.array(walletAppKeySchema) })
  .openapi('WalletAppKeyList', { description: "The app's keys, the active one first; a retired key stays published until the tokens it signed expire." });

const walletAppOAuthClientSchema = z
  .object({
    method: z.enum(WALLET_APP_OAUTH_METHODS).openapi({ example: 'google' }),
    clientId: z.string().nullable().openapi({ example: '1234567890-abc.apps.googleusercontent.com', description: 'Null until one is saved. The secret is never answered.' }),
    redirectUri: z.string().nullable().openapi({
      example: 'https://auth.cosmospay.lat/source/oauth/callback/wa-3f9a2c71d04e8b5a6c1f2e90-google/',
      description: "What to register as the redirect URI in the provider's console.",
    }),
    updatedAt: z.string().nullable().openapi({ example: '2026-12-06T20:00:00.000Z' }),
  })
  .openapi('WalletAppOAuthClient', { description: "The app's own OAuth client for one method, optional: without one, Google and GitHub are Cosmos Pay's sign-in." });

const walletAppSchema = z
  .object({
    id: z.string().openapi({
      example: 'app_3f9a2c71d04e8b5a6c1f2e90',
      description: 'Public. Sent as `X-Cosmos-App` from the app\'s pages, and the `aud` of its identity tokens.',
    }),
    name: z.string().openapi({ example: 'Acme Rewards' }),
    logoUrl: z.string().nullable().openapi({ example: 'https://acme.example/logo.png' }),
    mode: z.enum(WALLET_APP_MODES).openapi({ example: 'isolated' }),
    allowedOrigins: z.array(z.string()).openapi({ example: ['https://acme.example'] }),
    returnUrls: z.array(z.string()).openapi({ example: ['https://acme.example/auth/done'] }),
    methods: z.array(z.enum(WALLET_APP_METHODS)).openapi({ example: ['google', 'email'] }),
    chains: z.array(z.enum(WALLET_APP_CHAINS as [WalletAppChain, ...WalletAppChain[]])).openapi({
      example: ['stellar', 'solana', 'base', 'tron'],
      description: "The networks its users hold wallets on: any network a payment settles on but Aleo for an isolated app, only stellar, solana, monad and arc for a shared one. A sign-in attaches a new wallet only on these, and the identity token lists only the wallets on these.",
    }),
    status: z.enum(WALLET_APP_STATUSES).openapi({ example: 'active' }),
    review: walletAppReviewSchema.nullable().openapi({ description: 'Null for an isolated app, which needs no review.' }),
    jwksUrl: z.string().openapi({
      example: 'https://api.cosmospay.lat/v1/wallet-apps/jwks/app_3f9a2c71d04e8b5a6c1f2e90',
      description: "The app's own key set: its backend verifies identity tokens against it.",
    }),
    createdAt: z.string().openapi({ example: '2026-12-06T20:00:00.000Z' }),
    updatedAt: z.string().openapi({ example: '2026-12-06T20:00:00.000Z' }),
    users: z
      .object({
        total: z.number().int().openapi({ example: 1240 }),
        active30d: z.number().int().openapi({ example: 310 }),
      })
      .optional()
      .openapi({ description: 'Only on the read of one app.' }),
    keys: z.array(walletAppKeySchema).optional().openapi({ description: 'Only on the read of one app.' }),
    oauthClients: z.array(walletAppOAuthClientSchema).optional().openapi({ description: 'Only on the read of one app: one entry per OAuth method.' }),
  })
  .openapi('WalletApp', { description: 'An app that signs its own users in with Cosmos wallet sign-in.' });

const walletAppListSchema = z
  .object({
    data: z.array(walletAppSchema),
    total: z.number().int().openapi({ example: 2 }),
  })
  .openapi('WalletAppList', { description: "The organization's wallet apps, newest first." });

const walletAppUserSchema = z
  .object({
    id: z.string().openapi({
      example: 'cmabc123def456ghi789jkl0',
      description: "The user's id in this app: the `sub` of their identity tokens. Different in each app.",
    }),
    email: z.string().openapi({ example: 'ana@example.com' }),
    name: z.string().openapi({ example: 'Ana' }),
    avatar: z.string().nullable().openapi({ example: null }),
    method: z.string().openapi({ example: 'google' }),
    wallets: z
      .array(z.object({ chain: z.string(), address: z.string() }))
      .openapi({ example: [{ chain: 'stellar', address: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' }] }),
    createdAt: z.string().openapi({ example: '2026-12-06T20:00:00.000Z' }),
    lastSeenAt: z.string().openapi({ example: '2026-12-06T21:00:00.000Z' }),
  })
  .openapi('WalletAppUser', { description: 'One person who signed in to the app.' });

const walletAppUserListSchema = z
  .object({
    data: z.array(walletAppUserSchema),
    total: z.number().int().openapi({ example: 1240 }),
    take: z.number().int().openapi({ example: 50 }),
    skip: z.number().int().openapi({ example: 0 }),
  })
  .openapi('WalletAppUserList', { description: "A page of an app's users, most recently seen first." });

const walletAppDeletedSchema = z
  .object({
    id: z.string().openapi({ example: 'app_3f9a2c71d04e8b5a6c1f2e90', description: 'Id of the deleted app.' }),
    deleted: z.boolean().openapi({ example: true, description: 'Always true.' }),
  })
  .openapi('WalletAppDeleted', { description: 'The app that was deleted.' });

const orgOnly = z.object({ org: requiredOrgQuery });
const appParam = pathParam('id', 'app_3f9a2c71d04e8b5a6c1f2e90', 'The wallet app id.');
const oauthParams = z.object({
  id: z.string().openapi({ param: { name: 'id', in: 'path' }, example: 'app_3f9a2c71d04e8b5a6c1f2e90', description: 'The wallet app id.' }),
  method: z.enum(WALLET_APP_OAUTH_METHODS).openapi({ param: { name: 'method', in: 'path' }, example: 'google', description: 'google or github.' }),
});

registerRoutes([
  {
    method: 'get',
    path: '/api/wallet-apps',
    tags: [TAG],
    summary: 'List wallet apps',
    description: "Every app of the organization, newest first, disabled ones included. Any member may read.",
    security: sessionSecurity,
    request: { query: orgOnly },
    responses: {
      200: jsonOk(walletAppListSchema, 'ListWalletAppsResponse', 'Wallet apps fetched successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      500: errors.internalError,
    },
  },
  {
    method: 'post',
    path: '/api/wallet-apps',
    tags: [TAG],
    summary: 'Register a wallet app',
    description:
      'Creates an app for the organization (at most 20). `mode` is fixed at creation: `isolated` gives each person a wallet per app, `shared` uses their own Cosmos Pay Wallet and needs `reviewRequest`: it starts pending until Cosmos Pay approves it. `chains` are the networks its users hold wallets on (Stellar when none is named): an isolated app may pick any network a payment settles on but Aleo, a shared one only stellar, solana, monad and arc. Requires `walletApps:create`.',
    security: sessionSecurity,
    request: { query: orgOnly, ...jsonBody(createWalletAppBodySchema.openapi('CreateWalletAppBody')) },
    responses: {
      201: jsonCreated(walletAppSchema, 'CreateWalletAppResponse', 'Wallet app created successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      500: errors.internalError,
    },
  },
  {
    method: 'get',
    path: '/api/wallet-apps/{id}',
    tags: [TAG],
    summary: 'Get a wallet app',
    description: 'One app with how many people ever signed in and how many did in the last 30 days.',
    security: sessionSecurity,
    request: { params: appParam, query: orgOnly },
    responses: {
      200: jsonOk(walletAppSchema, 'GetWalletAppResponse', 'Wallet app fetched successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'patch',
    path: '/api/wallet-apps/{id}',
    tags: [TAG],
    summary: 'Change a wallet app',
    description:
      'Name, logo, origins, return URLs, methods, chains or `status`. A removed chain keeps the wallets users hold on it and only hides them from the app. `disabled` stops every sign-in and keeps the users and their backups, so enabling it again brings everything back. An approved shared app whose name, logo or origins change goes back to pending review. Requires `walletApps:edit`.',
    security: sessionSecurity,
    request: { params: appParam, query: orgOnly, ...jsonBody(updateWalletAppBodySchema.openapi('UpdateWalletAppBody')) },
    responses: {
      200: jsonOk(walletAppSchema, 'UpdateWalletAppResponse', 'Wallet app updated successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'delete',
    path: '/api/wallet-apps/{id}',
    tags: [TAG],
    summary: 'Delete a wallet app',
    description:
      "Deletes the app for good: its sign-in stops at once. In an `isolated` app every user account goes with it, with the cloud backups of their wallets (the wallets stay on the users' devices); in a `shared` app only the users' link to the app goes. To keep everything, set `status: disabled` instead. Requires `walletApps:delete`.",
    security: sessionSecurity,
    request: { params: appParam, query: orgOnly },
    responses: {
      200: jsonOk(walletAppDeletedSchema, 'DeleteWalletAppResponse', 'Wallet app deleted successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'get',
    path: '/api/wallet-apps/{id}/users',
    tags: [TAG],
    summary: "List a wallet app's users",
    description: 'Most recently seen first, `take` up to 100: email, name, sign-in method and wallet addresses.',
    security: sessionSecurity,
    request: { params: appParam, query: z.object({ org: requiredOrgQuery, take: takeQuery, skip: skipQuery }) },
    responses: {
      200: jsonOk(walletAppUserListSchema, 'ListWalletAppUsersResponse', 'Wallet app users fetched successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'post',
    path: '/api/wallet-apps/{id}/review',
    tags: [TAG],
    summary: 'Ask Cosmos Pay to review a shared app',
    description:
      'Sends a new request after a refusal, or changes what a pending one says; the app goes back to pending. An isolated app has no review and an approved one nothing to ask (400). Requires `walletApps:edit`.',
    security: sessionSecurity,
    request: { params: appParam, query: orgOnly, ...jsonBody(requestWalletAppReviewBodySchema.openapi('RequestWalletAppReviewBody')) },
    responses: {
      200: jsonOk(walletAppSchema, 'RequestWalletAppReviewResponse', 'Review requested successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'get',
    path: '/api/wallet-apps/{id}/keys',
    tags: [TAG],
    summary: "List a wallet app's signing keys",
    description: "The app's own keys, the active one first. Only their ids and dates: the private halves never leave the Payments API.",
    security: sessionSecurity,
    request: { params: appParam, query: orgOnly },
    responses: {
      200: jsonOk(walletAppKeyListSchema, 'ListWalletAppKeysResponse', 'Wallet app keys fetched successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'post',
    path: '/api/wallet-apps/{id}/keys/rotate',
    tags: [TAG],
    summary: "Rotate a wallet app's signing key",
    description:
      'Makes a new key that signs from now on. The previous one stays in the key set until the tokens it signed expire, so nobody is signed out, unless `revokePrevious` drops it at once. Requires `walletApps:edit`.',
    security: sessionSecurity,
    request: { params: appParam, query: orgOnly, ...jsonBody(rotateWalletAppKeyBodySchema.openapi('RotateWalletAppKeyBody')) },
    responses: {
      200: jsonOk(walletAppKeyListSchema, 'RotateWalletAppKeyResponse', 'Wallet app key rotated successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'put',
    path: '/api/wallet-apps/{id}/oauth/{method}',
    tags: [TAG],
    summary: "Save a wallet app's own OAuth client",
    description:
      "The developer's Google or GitHub client id and secret: the app's users sign in with them, never with Cosmos Pay's. The secret goes to the sign-in provider and is never answered. Saving again replaces it. Requires `walletApps:edit`.",
    security: sessionSecurity,
    request: { params: oauthParams, query: orgOnly, ...jsonBody(saveWalletAppOAuthClientBodySchema.openapi('SaveWalletAppOAuthClientBody')) },
    responses: {
      200: jsonOk(walletAppOAuthClientSchema, 'SaveWalletAppOAuthClientResponse', 'OAuth client saved successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
  {
    method: 'delete',
    path: '/api/wallet-apps/{id}/oauth/{method}',
    tags: [TAG],
    summary: "Remove a wallet app's own OAuth client",
    description: 'The method stops being offered on the sign-in screen until a client is saved again. Requires `walletApps:edit`.',
    security: sessionSecurity,
    request: { params: oauthParams, query: orgOnly },
    responses: {
      200: jsonOk(walletAppOAuthClientSchema, 'RemoveWalletAppOAuthClientResponse', 'OAuth client removed successfully'),
      400: errors.badRequest,
      401: errors.unauthorized,
      403: errors.forbidden,
      404: errors.notFound,
      500: errors.internalError,
    },
  },
]);
