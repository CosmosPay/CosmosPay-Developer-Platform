/* The bearer token the Cosmos Explorer (explorer.cosmospay.lat) sends to GET /api/explorer/account:
   an access token Authentik issued to the explorer's own OAuth2/OIDC client ("Cosmos Explorer"),
   checked here, by this app, on every call:

   - RS256 only. `alg: none`, HS256 (a token "signed" with the public key as an HMAC secret) and
     every other algorithm are refused before any key is looked up.
   - The signature against the issuer's JWKS, found through its discovery document, cached by
     jose's remote key set (ten minutes; a token with a key id the cache does not hold refetches the
     set, at most every 30 seconds, which is how a rotated signing key is picked up).
   - `iss` exactly the configured issuer, `aud` exactly the explorer's client id (a string, or a list
     holding only it), `exp` required and `nbf` honoured, both with 30 seconds of leeway.
   - `sub` an Authentik user UUID. The explorer's provider and this platform's own ("Cosmos Pay",
     Better Auth's `ak`, src/lib/auth.ts) both use `sub_mode=user_uuid`, so the explorer's `sub` is
     the `accountId` of this platform's `ak` account row (src/lib/explorer/account.ts). Before
     2026-10-31 that provider's `sub` was the email, and accounts were taken over through it
     (2026-10-11); a `sub` that is not a UUID is refused, so an explorer provider ever switched to
     another `sub_mode` can never land on an email-keyed row.

   A token problem of any kind is one answer, `invalid_token`, never which check failed. An issuer
   that cannot be reached (discovery or keys) is `unavailable`, which is not the token's fault.
   Imports nothing but jose, so the unit tests load it. */
import { createRemoteJWKSet, customFetch, errors, jwtVerify, type JWTVerifyGetKey } from "jose";

export const EXPLORER_TOKEN_ALGORITHMS = ["RS256"] as const;
/** Leeway on `exp` and `nbf`, for clocks that drift apart. */
export const EXPLORER_TOKEN_LEEWAY_SECONDS = 30;
/** A JWT longer than this is not one Authentik issued; refused before it is parsed. */
const MAX_TOKEN_LENGTH = 8192;

const USER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BEARER = /^Bearer[ \t]+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)[ \t]*$/i;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface ExplorerOidcConfig {
  issuer: string;
  clientId: string;
}

/**
 * The explorer link's configuration, or null while it is off: both values set, the issuer an
 * https URL (http only on a loopback host, for a local Authentik) without query or fragment, and the
 * client id one printable token. Null turns the route off (503 `explorer_link_disabled`).
 */
export function explorerOidcConfig(issuer: string | null | undefined, clientId: string | null | undefined): ExplorerOidcConfig | null {
  const iss = (issuer ?? "").trim();
  const id = (clientId ?? "").trim();
  if (!iss || !id || id.length > 255 || !/^[\x21-\x7e]+$/.test(id)) return null;
  let url: URL;
  try {
    url = new URL(iss);
  } catch {
    return null;
  }
  if (url.search || url.hash || url.username || url.password) return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))) return null;
  return { issuer: iss, clientId: id };
}

/** The token of an `Authorization: Bearer <jwt>` header, or null for anything else. */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header || header.length > MAX_TOKEN_LENGTH + 16) return null;
  const match = BEARER.exec(header);
  return match && match[1].length <= MAX_TOKEN_LENGTH ? match[1] : null;
}

/** Whether `sub` is an Authentik user UUID (`sub_mode=user_uuid`). */
export function isUserUuid(sub: unknown): sub is string {
  return typeof sub === "string" && USER_UUID.test(sub);
}

/** OIDC discovery's address for an issuer: `<issuer>/.well-known/openid-configuration`. */
export function discoveryUrl(issuer: string): string {
  return `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
}

/**
 * The JWKS address a discovery document names, or null when the document is not the issuer's: its
 * `issuer` must be exactly the configured one (OIDC Discovery, section 4.3) and its `jwks_uri` on
 * the issuer's own origin, so neither a wrong document nor a redirect sends the key lookup elsewhere.
 */
export function jwksUriFromDiscovery(doc: unknown, issuer: string): string | null {
  if (!doc || typeof doc !== "object") return null;
  const { issuer: named, jwks_uri: jwksUri } = doc as { issuer?: unknown; jwks_uri?: unknown };
  if (named !== issuer || typeof jwksUri !== "string") return null;
  try {
    const keys = new URL(jwksUri);
    return keys.origin === new URL(issuer).origin && !keys.username && !keys.password ? keys.href : null;
  } catch {
    return null;
  }
}

/** The issuer's discovery or its keys could not be read: not a token problem. */
export class ExplorerKeysUnavailable extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ExplorerKeysUnavailable";
  }
}

export interface ExplorerKeysOptions {
  /** The fetch both lookups use (tests pass one that answers locally). */
  fetch?: typeof fetch;
  /** How long one request to Authentik may take. */
  timeoutMs?: number;
  /** How long a failed discovery is remembered before it is tried again. */
  retryMs?: number;
  /** jose: the least time between two refetches of the key set for an unknown key id. */
  cooldownMs?: number;
  /** jose: how long a fetched key set is used before it is fetched again. */
  cacheMaxAgeMs?: number;
}

/* A key lookup that failed because of the TOKEN (no key with its id, or several): everything else
   that goes wrong while finding the key is the issuer's side. */
const TOKEN_KEY_ERRORS = new Set<string>([errors.JWKSNoMatchingKey.code, errors.JWKSMultipleMatchingKeys.code]);

/**
 * The issuer's signing keys, as jose's key lookup: discovery first (once, then remembered; a
 * failure is retried after `retryMs`), then the remote key set it names, cached and refetched on
 * rotation by jose. A lookup that cannot reach Authentik throws {@link ExplorerKeysUnavailable}.
 */
export function createExplorerKeys(issuer: string, options: ExplorerKeysOptions = {}): JWTVerifyGetKey {
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const retryMs = options.retryMs ?? 30_000;
  let keys: JWTVerifyGetKey | null = null;
  let pending: Promise<JWTVerifyGetKey> | null = null;
  let failedAt = Number.NEGATIVE_INFINITY;

  const discover = async (): Promise<JWTVerifyGetKey> => {
    let doc: unknown;
    try {
      const res = await fetchImpl(discoveryUrl(issuer), {
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status !== 200) throw new Error(`discovery answered ${res.status}`);
      doc = await res.json();
    } catch (cause) {
      throw new ExplorerKeysUnavailable("The issuer's discovery document could not be read", { cause });
    }
    const jwksUri = jwksUriFromDiscovery(doc, issuer);
    if (!jwksUri) throw new ExplorerKeysUnavailable("The discovery document does not belong to the configured issuer");
    return createRemoteJWKSet(new URL(jwksUri), {
      timeoutDuration: timeoutMs,
      cooldownDuration: options.cooldownMs ?? 30_000,
      cacheMaxAge: options.cacheMaxAgeMs ?? 600_000,
      [customFetch]: fetchImpl,
    });
  };

  const resolved = async (): Promise<JWTVerifyGetKey> => {
    if (keys) return keys;
    if (Date.now() - failedAt < retryMs) throw new ExplorerKeysUnavailable("The issuer's discovery failed recently");
    pending ??= discover()
      .then((found) => (keys = found))
      .catch((err) => {
        failedAt = Date.now();
        throw err;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };

  return async (header, token) => {
    const lookup = await resolved();
    try {
      return await lookup(header, token);
    } catch (err) {
      if (err instanceof errors.JOSEError && TOKEN_KEY_ERRORS.has(err.code)) throw err;
      throw new ExplorerKeysUnavailable("The issuer's signing keys could not be read", { cause: err });
    }
  };
}

export type ExplorerTokenOutcome =
  | { ok: true; subject: string }
  | { ok: false; error: "invalid_token" | "unavailable" };

/** Whether `aud` is exactly the client id: the string, or a list holding only it. */
function onlyAudience(aud: unknown, clientId: string): boolean {
  return aud === clientId || (Array.isArray(aud) && aud.length === 1 && aud[0] === clientId);
}

/**
 * Checks an explorer access token (see the top of this file) and answers its `sub`, or
 * `invalid_token` for any problem with the token, or `unavailable` when the issuer's keys could not
 * be read. `currentDate` is for tests.
 */
export async function verifyExplorerToken(
  token: string,
  config: ExplorerOidcConfig & { keys: JWTVerifyGetKey; currentDate?: Date },
): Promise<ExplorerTokenOutcome> {
  try {
    const { payload } = await jwtVerify(token, config.keys, {
      algorithms: [...EXPLORER_TOKEN_ALGORITHMS],
      issuer: config.issuer,
      audience: config.clientId,
      clockTolerance: EXPLORER_TOKEN_LEEWAY_SECONDS,
      requiredClaims: ["iss", "aud", "sub", "exp"],
      currentDate: config.currentDate,
    });
    if (!onlyAudience(payload.aud, config.clientId) || !isUserUuid(payload.sub)) return { ok: false, error: "invalid_token" };
    return { ok: true, subject: payload.sub };
  } catch (err) {
    return { ok: false, error: err instanceof ExplorerKeysUnavailable ? "unavailable" : "invalid_token" };
  }
}
