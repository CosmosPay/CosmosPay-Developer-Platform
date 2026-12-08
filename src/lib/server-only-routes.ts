/* Routes another server calls, never a browser: the Cosmos Explorer's server reads
   GET /api/explorer/account with its user's Authentik token (src/pages/api/explorer/account.ts),
   on the VPS's loopback, and the route may also answer on the platform's public host. The
   middleware gives these no CORS at all, whatever the Origin (not even the session's allowlist or
   localhost): a page on another site must never be able to read them with a token it holds, and
   no browser needs to. Pure, so the unit tests load it. */

const SERVER_ONLY_PREFIXES = ["/api/explorer"] as const;

/** Whether `pathname` is a server-to-server route (no CORS, no preflight). */
export function isServerOnlyRoute(pathname: string): boolean {
  const path = pathname.toLowerCase();
  return SERVER_ONLY_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
