/* Mock answers for Auth (wallet apps: `/api/wallet-apps/**`).

   Two ways, picked at start:
   - In memory (default): sample apps and users per organization, created and changed here.
   - Live, when COSMOS_MOCK_WALLET_APPS_URL names a community server (a local one, `npm run dev`
     in its repo) and COSMOS_MOCK_WALLET_APPS_SECRET equals its APISIX_GATEWAY_SECRET: every call
     goes to its real `/v1/wallet-apps`, server to server, as the platform does in production,
     under COSMOS_MOCK_WALLET_APPS_ORG (else the dashboard's organization). An app made here is
     then a real app: its id signs people in on that server.

   The platform console's review of shared apps (`/api/admin/wallet-apps`) is always answered in
   memory, over the sample organizations' apps: the real one needs the console's marker. */
import type { AdminWalletApp, WalletApp, WalletAppKey, WalletAppOAuthClient, WalletAppUser } from "@/lib/cosmos";
import {
  badRequest,
  conflict,
  created,
  notFound,
  ok,
  route,
  type MockRequest,
  type MockRoute,
} from "@/lib/mock/http";
import { mockStore } from "@/lib/mock/store";
import { ApiStatus, jsonError } from "@/lib/http";
import { MOCK_ORG_SEEDS } from "@/lib/mock/shared";
import { tronAddress } from "@/lib/mock/fixtures";
import {
  WALLET_APP_CHAINS,
  WALLET_APP_MAX_PER_ORG,
  WALLET_APP_METHODS,
  WALLET_APP_OAUTH_METHODS,
  WALLET_APP_REVIEW_NOTE_MIN,
  WALLET_APP_REVIEW_REQUEST_MAX,
  WALLET_APP_REVIEW_REQUEST_MIN,
  chainsProblem,
  isOauthMethod,
  originProblem,
} from "@/schemas/wallet-apps";

const LIVE_URL = (process.env.COSMOS_MOCK_WALLET_APPS_URL || "").replace(/\/+$/, "");
const LIVE_SECRET = process.env.COSMOS_MOCK_WALLET_APPS_SECRET || "";
const LIVE_ORG = process.env.COSMOS_MOCK_WALLET_APPS_ORG || "";
const live = () => Boolean(LIVE_URL && LIVE_SECRET);

/* ------------------------------ live ------------------------------ */

async function forward(req: MockRequest, method: string, path: string, body?: unknown): Promise<Response> {
  const org = LIVE_ORG || req.org;
  if (!org) return badRequest("An organization is required");
  const url = new URL(`${LIVE_URL}/v1/wallet-apps${path}`);
  for (const k of ["take", "skip"]) {
    const v = req.url.searchParams.get(k);
    if (v) url.searchParams.set(k, v);
  }
  let res: globalThis.Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Gateway-Secret": LIVE_SECRET,
        "X-Consumer-Username": `cosmos_mock_${req.user.id}`,
        "X-Consumer-Role": "admin",
        "X-Consumer-Env": "dev",
        "X-Consumer-Org": org,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return jsonError({ message: "Could not reach the Payments service", code: 502, status: ApiStatus.BAD_REQUEST });
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const m = json?.message;
    const message = Array.isArray(m) ? m.join(", ") : typeof m === "string" ? m : `Payments request failed (${res.status})`;
    if (res.status === 404) return notFound(message);
    return jsonError({ message, code: res.status, status: ApiStatus.BAD_REQUEST });
  }
  return method === "POST" ? created(json, "Wallet app created successfully") : ok(json);
}

/* ---------------------------- in memory ---------------------------- */

/* Each app carries its keys and its OAuth clients' ids here; the list answers neither. */
interface StoredApp extends WalletApp {
  keys: WalletAppKey[];
  clients: Partial<Record<(typeof WALLET_APP_OAUTH_METHODS)[number], { clientId: string; updatedAt: string }>>;
  reviewedBy?: string | null;
}

interface OrgApps {
  apps: StoredApp[];
  users: Record<string, WalletAppUser[]>;
}

const JWKS_BASE = "https://api.cosmospay.lat/v1/wallet-apps/jwks/";
const SOURCE_CALLBACK = "https://auth.cosmospay.lat/source/oauth/callback/";
// Five minutes past the token's hour: how long a retired key stays published.
const RETIRED_GRACE_MS = 70 * 60_000;

const hex = (n: number, seed: number) => {
  let out = "";
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    out += (x % 16).toString(16);
  }
  return out;
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const solanaAddress = (seed: number) => [...hex(44, seed)].map((c, i) => B58[(parseInt(c, 16) * 7 + i) % 58]).join("");
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const newKid = (seed: number) => [...hex(43, seed)].map((c, i) => B64URL[(parseInt(c, 16) * 4 + i) % 64]).join("");
const newKey = (seed: number, at: string): WalletAppKey => ({ kid: newKid(seed), status: "active", createdAt: at, retiredAt: null });

function seed(org: string): OrgApps {
  const s = [...org].reduce((a, c) => a + c.charCodeAt(0), 0);
  const day = 86_400_000;
  const now = Date.now();
  const rewardsId = `app_${hex(24, s + 1)}`;
  const rewards: StoredApp = {
    id: rewardsId,
    name: "Acme Rewards",
    logoUrl: null,
    logoInEmail: false,
    mode: "isolated",
    allowedOrigins: ["https://rewards.acme.example", "http://localhost:5173"],
    returnUrls: ["https://rewards.acme.example/auth/done"],
    methods: ["google", "github", "email"],
    chains: ["stellar", "solana", "base", "tron"],
    status: "active",
    review: null,
    jwksUrl: `${JWKS_BASE}${rewardsId}`,
    createdAt: new Date(now - 12 * day).toISOString(),
    updatedAt: new Date(now - 2 * day).toISOString(),
    keys: [newKey(s + 3, new Date(now - 12 * day).toISOString())],
    // Google saved, GitHub not yet: the app's view shows GitHub is not offered.
    clients: { google: { clientId: `${hex(12, s + 4)}-acme.apps.googleusercontent.com`, updatedAt: new Date(now - 11 * day).toISOString() } },
  };
  const marketId = `app_${hex(24, s + 2)}`;
  const market: StoredApp = {
    id: marketId,
    name: "Acme Market",
    logoUrl: null,
    logoInEmail: false,
    mode: "shared",
    allowedOrigins: ["https://market.acme.example"],
    returnUrls: [],
    methods: ["google", "email", "x", "discord"],
    chains: ["stellar", "solana", "monad", "arc"],
    status: "active",
    review: {
      status: "pending",
      request: "A marketplace where buyers pay sellers from the Cosmos Pay Wallet they already hold, so they do not open a second wallet for it.",
      note: null,
      reviewedAt: null,
    },
    jwksUrl: `${JWKS_BASE}${marketId}`,
    createdAt: new Date(now - 30 * day).toISOString(),
    updatedAt: new Date(now - 30 * day).toISOString(),
    keys: [newKey(s + 5, new Date(now - 30 * day).toISOString())],
    clients: {},
  };
  const people: [string, string, string, number][] = [
    ["ana@example.com", "Ana Torres", "google", 0.1],
    ["bruno@example.com", "Bruno Diaz", "email", 1.5],
    ["carla@example.com", "Carla Ruiz", "github", 4],
    ["diego@example.com", "Diego Paz", "google", 9],
    ["elena@example.com", "Elena Sosa", "email", 41],
  ];
  const users = people.map(([email, name, method, daysAgo], i) => ({
    id: `cm${hex(22, s + 10 + i)}`,
    email,
    name,
    avatar: null,
    method,
    // Every other person also holds a Solana wallet, Bruno signs in with a Base wallet and Carla
    // with a Tron one; Diego's Monad one is on a chain the app does not offer, so it is never listed.
    wallets: [
      { chain: "stellar", address: `GA${hex(54, s + 20 + i).toUpperCase().replace(/[0189]/g, "Q")}` },
      ...(i % 2 === 0 ? [{ chain: "solana", address: solanaAddress(s + 30 + i) }] : []),
      ...(i === 1 ? [{ chain: "base", address: `0x${hex(40, s + 50 + i)}` }] : []),
      ...(i === 2 ? [{ chain: "tron", address: tronAddress(`wallet-app:${org}:${i}`) }] : []),
      ...(i === 3 ? [{ chain: "monad", address: `0x${hex(40, s + 40 + i)}` }] : []),
    ],
    createdAt: new Date(now - (daysAgo + 3) * day).toISOString(),
    lastSeenAt: new Date(now - daysAgo * day).toISOString(),
  }));
  return { apps: [rewards, market], users: { [rewards.id]: users, [market.id]: [] } };
}

// Every organization whose apps were read, so the platform console sees them all.
const touched = () => mockStore("wallet-apps:orgs", () => new Set<string>(MOCK_ORG_SEEDS.map((o) => o.id)));
const orgApps = (org: string) => {
  touched().add(org);
  return mockStore(`wallet-apps:${org}`, () => seed(org));
};

/* A key past its grace drops out of the set, as the server's rotation deletes it. */
const published = (app: StoredApp) => {
  const cut = Date.now() - RETIRED_GRACE_MS;
  return app.keys.filter((k) => k.status === "active" || (k.retiredAt && Date.parse(k.retiredAt) >= cut));
};

/** The app as the list answers it: no keys, no clients. */
function wire(app: StoredApp): WalletApp {
  const { keys: _keys, clients: _clients, reviewedBy: _by, ...rest } = app;
  return rest;
}

function clientWire(app: StoredApp, method: (typeof WALLET_APP_OAUTH_METHODS)[number]): WalletAppOAuthClient {
  const c = app.clients[method];
  const slug = `wa-${app.id.slice(4)}-${method}`;
  return { method, clientId: c?.clientId ?? null, redirectUri: `${SOURCE_CALLBACK}${slug}/`, updatedAt: c?.updatedAt ?? null };
}

/** The read of one app: its user counts, its keys and its OAuth clients. */
function detail(o: OrgApps, app: StoredApp): WalletApp {
  const list = o.users[app.id] ?? [];
  const since = Date.now() - 30 * 86_400_000;
  return {
    ...wire(app),
    users: { total: list.length, active30d: list.filter((u) => Date.parse(u.lastSeenAt) >= since).length },
    keys: published(app).sort((a, b) => (a.status === b.status ? b.createdAt.localeCompare(a.createdAt) : a.status === "active" ? -1 : 1)),
    oauthClients: WALLET_APP_OAUTH_METHODS.map((m) => clientWire(app, m)),
  };
}

const findApp = (req: MockRequest): { o: OrgApps; app: StoredApp } | null => {
  if (!req.org) return null;
  const o = orgApps(req.org);
  const app = o.apps.find((a) => a.id === req.params.id);
  return app ? { o, app } : null;
};

function problems(body: Record<string, unknown>, mode: string): string | null {
  const origins = body.allowedOrigins;
  if (origins !== undefined) {
    if (!Array.isArray(origins) || !origins.length) return "allowedOrigins must name at least one origin";
    for (const o of origins) {
      const p = originProblem(String(o));
      if (p) return `allowedOrigins entry "${String(o)}" is not an origin`;
    }
  }
  const methods = body.methods;
  if (methods !== undefined && (!Array.isArray(methods) || !methods.length || methods.some((m) => !(WALLET_APP_METHODS as readonly string[]).includes(String(m))))) {
    return "methods must be some of google, github, email, x, discord";
  }
  // A shared app's users sign in with the Cosmos Pay Wallet, which holds keys on the four chains only.
  const chains = body.chains;
  if (chains !== undefined) {
    if (!Array.isArray(chains)) return "chains must be a list";
    const problem = chainsProblem(mode, chains.map(String));
    if (problem) return problem;
  }
  return null;
}

function memList(req: MockRequest): Response {
  if (!req.org) return badRequest("An organization is required");
  const o = orgApps(req.org);
  const data = [...o.apps].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(wire);
  return ok({ data, total: data.length });
}

function memCreate(req: MockRequest): Response {
  if (!req.org) return badRequest("An organization is required");
  const body = req.body ?? {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return badRequest("name is required");
  if (body.mode !== "isolated" && body.mode !== "shared") return badRequest("mode must be isolated or shared");
  const problem = problems(body, body.mode);
  if (problem) return badRequest(problem);
  const request = typeof body.reviewRequest === "string" ? body.reviewRequest.trim() : "";
  if (body.mode === "shared" && (request.length < WALLET_APP_REVIEW_REQUEST_MIN || request.length > WALLET_APP_REVIEW_REQUEST_MAX)) {
    return badRequest(`A shared app needs reviewRequest, ${WALLET_APP_REVIEW_REQUEST_MIN} to ${WALLET_APP_REVIEW_REQUEST_MAX} characters`);
  }
  if (body.mode === "isolated" && body.reviewRequest !== undefined) return badRequest("An isolated app has no review");
  const o = orgApps(req.org);
  if (o.apps.length >= WALLET_APP_MAX_PER_ORG) return conflict(`An organization has at most ${WALLET_APP_MAX_PER_ORG} wallet apps.`);
  const now = new Date().toISOString();
  const id = `app_${hex(24, Date.now() % 100000)}`;
  const app: StoredApp = {
    id,
    name,
    logoUrl: typeof body.logoUrl === "string" ? body.logoUrl : null,
    // The service reads no domain proof at create: the app has no id to name yet.
    logoInEmail: false,
    mode: body.mode,
    allowedOrigins: [...new Set((body.allowedOrigins as string[]).map((x) => x.trim()))],
    returnUrls: Array.isArray(body.returnUrls) ? [...new Set((body.returnUrls as string[]).map((x) => x.trim()))] : [],
    methods: WALLET_APP_METHODS.filter((m) => (body.methods as string[]).includes(m)),
    // Stellar when the create names none, as the service does; always in the service's order.
    chains: WALLET_APP_CHAINS.filter((c) => ((body.chains as string[] | undefined) ?? ["stellar"]).includes(c)),
    status: "active",
    review: body.mode === "shared" ? { status: "pending", request, note: null, reviewedAt: null } : null,
    jwksUrl: `${JWKS_BASE}${id}`,
    createdAt: now,
    updatedAt: now,
    keys: [newKey(Date.now() % 100000, now)],
    clients: {},
  };
  o.apps.push(app);
  o.users[app.id] = [];
  return created(wire(app), "Wallet app created successfully");
}

function memGet(req: MockRequest): Response {
  if (!req.org) return badRequest("An organization is required");
  const found = findApp(req);
  return found ? ok(detail(found.o, found.app)) : notFound("Wallet app not found");
}

function memUpdate(req: MockRequest): Response {
  if (!req.org) return badRequest("An organization is required");
  const body = req.body ?? {};
  if (body.mode !== undefined) return badRequest("mode is fixed at creation");
  const o = orgApps(req.org);
  const i = o.apps.findIndex((a) => a.id === req.params.id);
  if (i < 0) return notFound("Wallet app not found");
  const cur = o.apps[i];
  const problem = problems(body, cur.mode);
  if (problem) return badRequest(problem);
  // What was approved is what people see: a changed name, logo or origins asks again.
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const seen =
    (typeof body.name === "string" && body.name.trim() !== cur.name) ||
    (typeof body.logoUrl === "string" && body.logoUrl !== cur.logoUrl) ||
    (Array.isArray(body.allowedOrigins) && !same(body.allowedOrigins as string[], cur.allowedOrigins));
  const next: StoredApp = {
    ...cur,
    ...(cur.review?.status === "approved" && seen ? { review: { ...cur.review, status: "pending" as const, note: null, reviewedAt: null }, reviewedBy: null } : {}),
    ...(typeof body.name === "string" ? { name: body.name.trim() } : {}),
    // Mock mode reaches no domain, so no proof ever passes here.
    ...(typeof body.logoUrl === "string" ? { logoUrl: body.logoUrl, logoInEmail: false } : {}),
    ...(Array.isArray(body.allowedOrigins) ? { allowedOrigins: body.allowedOrigins as string[] } : {}),
    ...(Array.isArray(body.returnUrls) ? { returnUrls: body.returnUrls as string[] } : {}),
    ...(Array.isArray(body.methods) ? { methods: WALLET_APP_METHODS.filter((m) => (body.methods as string[]).includes(m)) } : {}),
    ...(Array.isArray(body.chains) ? { chains: WALLET_APP_CHAINS.filter((c) => (body.chains as string[]).includes(c)) } : {}),
    ...(body.status === "active" || body.status === "disabled" ? { status: body.status } : {}),
    updatedAt: new Date().toISOString(),
  };
  o.apps[i] = next;
  return ok(wire(next));
}

function memRemove(req: MockRequest): Response {
  if (!req.org) return badRequest("An organization is required");
  const o = orgApps(req.org);
  const i = o.apps.findIndex((a) => a.id === req.params.id);
  if (i < 0) return notFound("Wallet app not found");
  o.apps.splice(i, 1);
  delete o.users[req.params.id];
  return ok({ id: req.params.id, deleted: true });
}

function memUsers(req: MockRequest): Response {
  if (!req.org) return badRequest("An organization is required");
  const o = orgApps(req.org);
  const app = o.apps.find((a) => a.id === req.params.id);
  if (!app) return notFound("Wallet app not found");
  // Only the wallets on the app's chains, as the service lists them.
  const all = [...(o.users[req.params.id] ?? [])]
    .map((u) => ({ ...u, wallets: u.wallets.filter((w) => (app.chains as string[]).includes(w.chain)) }))
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  const take = Math.min(Number(req.url.searchParams.get("take")) || 50, 100);
  const skip = Number(req.url.searchParams.get("skip")) || 0;
  return ok({ data: all.slice(skip, skip + take), total: all.length, take, skip });
}

function memReview(req: MockRequest): Response {
  const found = findApp(req);
  if (!found) return notFound("Wallet app not found");
  const { app } = found;
  const request = typeof req.body?.request === "string" ? req.body.request.trim() : "";
  if (request.length < WALLET_APP_REVIEW_REQUEST_MIN || request.length > WALLET_APP_REVIEW_REQUEST_MAX) {
    return badRequest(`request must be ${WALLET_APP_REVIEW_REQUEST_MIN} to ${WALLET_APP_REVIEW_REQUEST_MAX} characters`);
  }
  if (!app.review) return badRequest("An isolated app has no review");
  if (app.review.status === "approved") return badRequest("This app is approved already");
  app.review = { status: "pending", request, note: null, reviewedAt: null };
  app.reviewedBy = null;
  app.updatedAt = new Date().toISOString();
  return ok(wire(app));
}

function memKeys(req: MockRequest): Response {
  const found = findApp(req);
  if (!found) return notFound("Wallet app not found");
  return ok({ data: detail(found.o, found.app).keys });
}

function memRotate(req: MockRequest): Response {
  const found = findApp(req);
  if (!found) return notFound("Wallet app not found");
  const { app } = found;
  const now = new Date().toISOString();
  app.keys = req.body?.revokePrevious === true
    ? []
    : published(app).map((k) => (k.status === "active" ? { ...k, status: "retired" as const, retiredAt: now } : k));
  app.keys.unshift(newKey(Date.now() % 100000, now));
  return ok({ data: detail(found.o, app).keys });
}

function memSaveOAuth(req: MockRequest): Response {
  const found = findApp(req);
  if (!found) return notFound("Wallet app not found");
  const method = req.params.method;
  if (!isOauthMethod(method)) return badRequest("The method must be google or github");
  const clientId = typeof req.body?.clientId === "string" ? req.body.clientId.trim() : "";
  const clientSecret = typeof req.body?.clientSecret === "string" ? req.body.clientSecret.trim() : "";
  if (!clientId || !clientSecret || /\s/.test(clientId) || /\s/.test(clientSecret)) return badRequest("clientId and clientSecret are required");
  // The secret is dropped here as the server hands it to the sign-in provider: never kept.
  found.app.clients[method] = { clientId, updatedAt: new Date().toISOString() };
  return ok(clientWire(found.app, method));
}

function memRemoveOAuth(req: MockRequest): Response {
  const found = findApp(req);
  if (!found) return notFound("Wallet app not found");
  const method = req.params.method;
  if (!isOauthMethod(method)) return badRequest("The method must be google or github");
  delete found.app.clients[method];
  return ok(clientWire(found.app, method));
}

/* ---------------------- the platform console ---------------------- */

function sharedApps(): { org: string; app: StoredApp }[] {
  return [...touched()].flatMap((org) => orgApps(org).apps.filter((a) => a.mode === "shared").map((app) => ({ org, app })));
}

function adminWire(org: string, app: StoredApp): AdminWalletApp {
  return { ...wire(app), organizationId: org, organizationName: MOCK_ORG_SEEDS.find((o) => o.id === org)?.name ?? null, review: { ...(app.review ?? { status: "pending", request: null, note: null, reviewedAt: null }), reviewedBy: app.reviewedBy ?? null } };
}

function adminList(req: MockRequest): Response {
  const want = req.url.searchParams.get("review");
  const all = sharedApps();
  const counts = { pending: 0, approved: 0, rejected: 0 };
  for (const { app } of all) if (app.review) counts[app.review.status] += 1;
  const rows = all
    .filter(({ app }) => !want || app.review?.status === want)
    .sort((a, b) => b.app.updatedAt.localeCompare(a.app.updatedAt));
  const take = Math.min(Number(req.url.searchParams.get("take")) || 50, 200);
  const skip = Number(req.url.searchParams.get("skip")) || 0;
  return ok({ data: rows.slice(skip, skip + take).map(({ org, app }) => adminWire(org, app)), total: rows.length, take, skip, counts });
}

function adminDecide(req: MockRequest, to: "approved" | "rejected"): Response {
  const found = sharedApps().find(({ app }) => app.id === req.params.id);
  const review = found?.app.review;
  if (!found || !review) return notFound("Wallet app not found");
  const { org, app } = found;
  const expected = req.body?.expectedUpdatedAt;
  if (typeof expected === "string" && Date.parse(expected) !== Date.parse(app.updatedAt)) {
    return conflict("The app changed since you read it. Read it again before deciding.");
  }
  if (review.status === to) return conflict(`This app is ${to} already`);
  const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
  if (to === "rejected" && note.length < WALLET_APP_REVIEW_NOTE_MIN) return badRequest(`note must be at least ${WALLET_APP_REVIEW_NOTE_MIN} characters`);
  const now = new Date().toISOString();
  app.review = { ...review, status: to, note: to === "rejected" ? note : null, reviewedAt: now };
  app.reviewedBy = req.user.id;
  app.updatedAt = now;
  return ok(adminWire(org, app));
}

/* ------------------------------ routes ------------------------------ */

// The mock signs everyone in as the sample owner, who may do everything; a member's refusal is
// the real route's (walletAppsAccess), not repeated here.
export const routes: MockRoute[] = [
  route("GET", "/api/wallet-apps", (req) => (live() ? forward(req, "GET", "") : memList(req))),
  route("POST", "/api/wallet-apps", (req) => (live() ? forward(req, "POST", "", req.body ?? {}) : memCreate(req))),
  route("GET", "/api/wallet-apps/:id", (req) => (live() ? forward(req, "GET", `/${encodeURIComponent(req.params.id)}`) : memGet(req))),
  route("PATCH", "/api/wallet-apps/:id", (req) => (live() ? forward(req, "PATCH", `/${encodeURIComponent(req.params.id)}`, req.body ?? {}) : memUpdate(req))),
  route("DELETE", "/api/wallet-apps/:id", (req) => (live() ? forward(req, "DELETE", `/${encodeURIComponent(req.params.id)}`) : memRemove(req))),
  route("GET", "/api/wallet-apps/:id/users", (req) => (live() ? forward(req, "GET", `/${encodeURIComponent(req.params.id)}/users`) : memUsers(req))),
  route("POST", "/api/wallet-apps/:id/review", (req) => (live() ? forward(req, "POST", `/${encodeURIComponent(req.params.id)}/review`, req.body ?? {}) : memReview(req))),
  route("GET", "/api/wallet-apps/:id/keys", (req) => (live() ? forward(req, "GET", `/${encodeURIComponent(req.params.id)}/keys`) : memKeys(req))),
  route("POST", "/api/wallet-apps/:id/keys/rotate", (req) => (live() ? forward(req, "POST", `/${encodeURIComponent(req.params.id)}/keys/rotate`, req.body ?? {}) : memRotate(req))),
  route("PUT", "/api/wallet-apps/:id/oauth/:method", (req) => (live() ? forward(req, "PUT", `/${encodeURIComponent(req.params.id)}/oauth/${encodeURIComponent(req.params.method)}`, req.body ?? {}) : memSaveOAuth(req))),
  route("DELETE", "/api/wallet-apps/:id/oauth/:method", (req) => (live() ? forward(req, "DELETE", `/${encodeURIComponent(req.params.id)}/oauth/${encodeURIComponent(req.params.method)}`) : memRemoveOAuth(req))),
  route("GET", "/api/admin/wallet-apps", adminList),
  route("POST", "/api/admin/wallet-apps/:id/approve", (req) => adminDecide(req, "approved")),
  route("POST", "/api/admin/wallet-apps/:id/reject", (req) => adminDecide(req, "rejected")),
];
