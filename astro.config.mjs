// @ts-check
import { defineConfig, envField } from 'astro/config';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';


import node from '@astrojs/node';

import react from '@astrojs/react';
import { loadEnv } from 'vite';

// Dev-only: `astro dev` (Vite) serves exact files from public/ but doesn't resolve directory
// requests (/docs/, /docs/sdk/overview/) to their index.html, so the statically-exported
// Fumadocs site 404s in dev even though the production node adapter serves it fine. This
// middleware serves public/docs at /docs during dev so the route behaves the same as in prod.
function cosmosDocsDevStatic() {
  const root = fileURLToPath(new URL('./public/docs', import.meta.url));
  const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
  };
  return {
    name: 'cosmos-docs-dev-static',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();
        const url = req.url.split('?')[0].split('#')[0];
        if (url !== '/docs' && !url.startsWith('/docs/')) return next();

        // Normalize /docs (no slash) -> /docs/ so relative links resolve.
        if (url === '/docs') {
          res.statusCode = 302;
          res.setHeader('Location', '/docs/');
          return res.end();
        }

        let rel;
        try {
          rel = decodeURIComponent(url.slice('/docs'.length));
        } catch {
          return next();
        }
        // Directory or extensionless path -> its index.html (matches next export trailingSlash).
        let candidate;
        if (rel.endsWith('/')) candidate = path.join(root, rel, 'index.html');
        else if (path.extname(rel)) candidate = path.join(root, rel);
        else candidate = path.join(root, rel, 'index.html');

        const resolved = path.resolve(candidate);
        if (resolved !== root && !resolved.startsWith(root + path.sep)) return next();

        fs.stat(resolved, (err, st) => {
          if (err || !st.isFile()) {
            // Next 16 client-prefetch segment files (`__next.*`) don't exist in a static
            // export, so answer 204 instead of a noisy 404 (navigation still works on click).
            if (url.includes('__next')) {
              res.statusCode = 204;
              return res.end();
            }
            return next();
          }
          res.setHeader('Content-Type', TYPES[path.extname(resolved).toLowerCase()] || 'application/octet-stream');
          fs.createReadStream(resolved).pipe(res);
        });
      });
    },
  };
}

// `virtual:page-dates`: when each source file and each block of the catalogs last changed, from
// git, read once per build (or dev server start) by scripts/page-dates.mjs, which runs with the
// `@/` alias (tests/setup.mjs) to share src/lib/seo/page-dates.ts. That module turns it into each
// indexable page's dateModified (JSON-LD), sitemap lastmod and "Updated" line. Without git history
// (no repository, or a shallow clone such as CI's) the maps are empty and every page dates to the
// build (BUILT_AT); so they are if the script fails.
function cosmosPageDates() {
  const id = 'virtual:page-dates';
  const resolved = `\0${id}`;
  let code;
  const read = () => {
    const cwd = fileURLToPath(new URL('.', import.meta.url));
    let found = { dates: {}, blocks: {} };
    try {
      const args = ['--disable-warning=ExperimentalWarning', '--disable-warning=DEP0205', '--experimental-strip-types', '--import', './tests/setup.mjs', 'scripts/page-dates.mjs'];
      found = JSON.parse(execFileSync(process.execPath, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] }));
    } catch (err) {
      console.warn(`[page-dates] git dates unavailable, every page dates to the build: ${err?.message ?? err}`);
    }
    return [
      `export const GIT_DATES = ${JSON.stringify(found.dates)};`,
      `export const GIT_BLOCKS = ${JSON.stringify(found.blocks)};`,
      `export const BUILT_AT = ${JSON.stringify(new Date().toISOString())};`,
      '',
    ].join('\n');
  };
  return {
    name: 'cosmos-page-dates',
    resolveId(source) {
      return source === id ? resolved : undefined;
    },
    load(source) {
      if (source !== resolved) return undefined;
      code ??= read();
      return code;
    },
  };
}

// The three public origins (src/components/cosmos/lib/constants.ts reads the same variables,
// with the same defaults), as hostnames for security.allowedDomains below, plus the company
// site's www host: src/lib/hosts.ts answers it with a 301 to the apex, which it can only do when
// Astro trusts that Host header (otherwise the request is read as the platform's).
const buildEnv = { ...loadEnv(process.env.NODE_ENV ?? 'production', process.cwd(), ''), ...process.env };
const SITE_HOST = new URL(buildEnv.PUBLIC_SITE_URL || 'https://cosmospay.lat').hostname;
const PUBLIC_DOMAINS = [
  ...new Set(
    [
      buildEnv.PUBLIC_SITE_URL || 'https://cosmospay.lat',
      buildEnv.PUBLIC_BETTER_AUTH_URL || 'https://dev.cosmospay.lat',
      buildEnv.PUBLIC_PAYMENTS_URL || 'https://payments.cosmospay.lat',
    ].map((origin) => new URL(origin).hostname),
  ),
  ...(SITE_HOST === 'localhost' || /^[\d.]+$/.test(SITE_HOST) ? [] : [`www.${SITE_HOST}`]),
];

// https://astro.build/config
export default defineConfig({
  // The platform's origin. This one app also answers cosmospay.lat and payments.cosmospay.lat
  // (src/lib/hosts.ts); canonical URLs follow the domain a page is served as (CosmosLayout).
  site: 'https://dev.cosmospay.lat',
  env: {
    schema: {
      DATABASE_URL: envField.string({ context: 'server', access: 'secret' }),
      BETTER_AUTH_SECRET: envField.string({ context: 'server', access: 'secret' }),
      BETTER_AUTH_URL: envField.string({ context: 'server', access: 'secret' }),
      // Same URL as BETTER_AUTH_URL, but exposed to the browser bundle so the
      // auth client (src/lib/auth-client.ts) points at the deployed domain in
      // production instead of a hardcoded localhost. Client env vars must be
      // PUBLIC_-prefixed; keep this in sync with BETTER_AUTH_URL. It is also the platform's
      // domain in the host routing (src/lib/hosts.ts).
      PUBLIC_BETTER_AUTH_URL: envField.string({ context: 'client', access: 'public' }),
      // The two other domains this app answers (src/lib/hosts.ts): the company site (landing,
      // /pricing, /tos) and the payments site (hosted checkout per payment link, the SEP-7
      // handler). Each route renders only on its own domain and redirects there from the
      // others. Inlined at build.
      PUBLIC_SITE_URL: envField.string({ context: 'client', access: 'public', optional: true, default: 'https://cosmospay.lat' }),
      PUBLIC_PAYMENTS_URL: envField.string({ context: 'client', access: 'public', optional: true, default: 'https://payments.cosmospay.lat' }),
      // The APISIX gateway INCLUDING its entry prefix. The checkout reads
      // `${PUBLIC_PAYMENTS_API_URL}/v1/payment-links/{id}` from the payer's browser: the server
      // budgets that public read per client address, so it must not be proxied through here.
      PUBLIC_PAYMENTS_API_URL: envField.string({ context: 'client', access: 'public', optional: true, default: 'https://api.cosmospay.lat/cosmos-api' }),
      // The web wallet; it reads `?uri=web+stellar:…` and prefills the payment.
      PUBLIC_WALLET_WEB_URL: envField.string({ context: 'client', access: 'public', optional: true, default: 'https://cosmospay.lat/wallet/' }),
      AUTHENTIK_CLIENT_ID: envField.string({ context: 'server', access: 'secret' }),
      AUTHENTIK_CLIENT_SECRET: envField.string({ context: 'server', access: 'secret' }),
      AUTHENTIK_DISCOVERY_URL: envField.string({ context: 'server', access: 'secret' }),
      APISIX_URL: envField.string({ context: 'server', access: 'secret' }),
      APISIX_ADMIN_KEY: envField.string({ context: 'server', access: 'secret' }),
      // The id every synced route derives from. APISSIX_ROUTE_ID is its old misspelling, still
      // read when APISIX_ROUTE_ID is unset so an older .env keeps working (src/lib/apisix-upstream.ts).
      APISIX_ROUTE_ID: envField.string({ context: 'server', access: 'secret', optional: true, default: '' }),
      APISSIX_ROUTE_ID: envField.string({ context: 'server', access: 'secret', optional: true, default: '' }),
      COSMOS_API_URL: envField.string({ context: 'server', access: 'secret' }),
      COSMOS_API_ENTRY: envField.string({ context: 'server', access: 'secret' }),
      COSMOS_API_REWRITE: envField.string({ context: 'server', access: 'secret' }),
      // Optional recovery hosts. Each SEP-30 recovery server is its OWN community-server
      // deployment (own database, own keys), reached on its own host. With both halves of
      // a pair set, the route sync adds a keyless SEP route (stellar.toml, /v1/sep10/*,
      // /v1/sep30/*) bound to that HOST and pointed at that UPSTREAM; an upstream may be a
      // comma-separated list of host:port replicas. Unset: no such route (src/lib/apisix-route.ts).
      COSMOS_RECOVERY_A_HOST: envField.string({ context: 'server', access: 'secret', optional: true, default: '' }),
      COSMOS_RECOVERY_A_UPSTREAM: envField.string({ context: 'server', access: 'secret', optional: true, default: '' }),
      COSMOS_RECOVERY_B_HOST: envField.string({ context: 'server', access: 'secret', optional: true, default: '' }),
      COSMOS_RECOVERY_B_UPSTREAM: envField.string({ context: 'server', access: 'secret', optional: true, default: '' }),
      // Shared secret APISIX injects on every proxied request (X-Gateway-Secret).
      // The dashboard reaches the Cosmos Payments API server-to-server, so it presents
      // this secret + the consumer identity itself, exactly as the gateway would.
      // Must equal the community server's APISIX_GATEWAY_SECRET; that service always
      // enforces it, so an empty value makes every Payments API call fail with 403.
      COSMOS_GATEWAY_SECRET: envField.string({ context: 'server', access: 'secret', optional: true, default: '' }),
      // Extra browser origins allowed to call this API cross-origin (comma-separated),
      // on top of the built-in defaults (cosmospay.lat, www.cosmospay.lat, dev.cosmospay.lat,
      // localhost, and Capacitor/Ionic webview origins for the CosmosPay Wallet). Handled by
      // src/middleware.ts. Leave empty to use only the defaults.
      CORS_ALLOWED_ORIGINS: envField.string({ context: 'server', access: 'public', optional: true, default: '' }),
      // Origins the APISIX routes allow cross-origin (comma-separated), so the wallet's
      // in-browser calls aren't blocked. Used by createRoute and createCallbackRoute. The public
      // payment-link read (hosted and embedded checkouts) has its own route answering any
      // origin without credentials (src/lib/apisix-keyless.ts), so it does not depend on this.
      COSMOS_API_CORS_ORIGINS: envField.string({ context: 'server', access: 'secret', optional: true, default: 'https://cosmospay.lat,https://dev.cosmospay.lat,https://payments.cosmospay.lat' }),
      // NOTE: the dashboard's /api/admin/* proxy needs NO admin secret of its own. The
      // Payments service used to demand one (COSMOS_ADMIN_API_SECRET, matched against its
      // ADMIN_API_CREDENTIALS) and failed closed without it, so every admin screen answered
      // 401 while the signed-in account's platform rights were perfectly fine. Who may use
      // that surface is decided HERE, against the account role (the same check that gates
      // assigning plans and roles), and the call is admitted there because it carries
      // COSMOS_GATEWAY_SECRET plus X-Cosmos-Internal, which APISIX strips from client
      // requests. Delete both variables from your environment if you still carry them.
      // --- Email (organization invitations, the contact form, KYC terms links) ---
      // SMTP only: SMTP_HOST/PORT/USER/PASS/SECURE, from SMTP_FROM. In production that is
      // Cosmos's own send-only mail server on this host (Postfix + OpenDKIM on 127.0.0.1:587),
      // so there is no third-party sending quota; SMTP_FROM must be on the domain it signs.
      // Without SMTP_HOST and SMTP_FROM, invites can't be sent and the API returns a clear
      // "email not configured" error. RESEND_API_KEY is no longer read.
      SMTP_HOST: envField.string({ context: 'server', access: 'secret', optional: true }),
      SMTP_PORT: envField.number({ context: 'server', access: 'secret', optional: true, default: 587 }),
      SMTP_USER: envField.string({ context: 'server', access: 'secret', optional: true }),
      SMTP_PASS: envField.string({ context: 'server', access: 'secret', optional: true }),
      SMTP_SECURE: envField.boolean({ context: 'server', access: 'secret', optional: true, default: false }),
      SMTP_FROM: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Where the payments gateway's contact form (POST /contact) sends what visitors write; the
      // visitor's address is the reply-to. Unset, it goes to the gateway's public contact address.
      CONTACT_EMAIL: envField.string({ context: 'server', access: 'secret', optional: true }),
      // --- Feature flags (plans & onboarding) ---
      // Whether the multi-step onboarding wizard runs. When false, a default
      // organization is auto-provisioned and the user lands straight on the dashboard.
      ONBOARDING_ENABLED: envField.boolean({ context: 'server', access: 'public', optional: true, default: true }),
      // Master switch for plan features (selection + changing). When false, all plan
      // UI is hidden and everyone stays on the default plan.
      PLANS_ENABLED: envField.boolean({ context: 'server', access: 'public', optional: true, default: true }),
      // Whether regular users may change their own plan. When false, only owner/admin
      // accounts can (e.g. via admin tools): "we manage plans for now".
      ALLOW_USER_PLAN_CHANGES: envField.boolean({ context: 'server', access: 'public', optional: true, default: true }),
      // Comma-separated plan ids offered for self-selection (onboarding + plan modal),
      // e.g. "starter,growth". Empty = every offered plan. The first entry is the plan
      // onboarding preselects. A plan no longer offered (the legacy "community") is ignored.
      ENABLED_PLANS: envField.string({ context: 'server', access: 'public', optional: true, default: '' }),
      // --- API reference (Swagger) ---
      // Exposes the portal's own API reference UI at /swagger (+ the /api/openapi.json spec). It's
      // a developer/internal tool, so it's ON in development and OFF in production by default; set
      // this true to also expose it in a given (e.g. staging) environment.
      API_DOCS_ENABLED: envField.boolean({ context: 'server', access: 'public', optional: true, default: false }),
      // --- Analytics ---
      // Google Analytics 4 Measurement ID (e.g. "G-XXXXXXXXXX"). Exposed to the browser.
      // When empty, the analytics snippet is not injected (no tracking in local dev).
      PUBLIC_GA_ID: envField.string({ context: 'client', access: 'public', optional: true, default: '' }),
      // --- SEO / Google Search Console ---
      // Site-ownership verification token for Google Search Console. Paste only the
      // `content` value from the "HTML tag" verification method (the part inside
      // content="..."), e.g. "abc123…". When set, a
      // <meta name="google-site-verification"> tag is injected on every public page, which is
      // all Search Console needs to verify ownership. Empty = no tag (local dev).
      // (Search Console can also verify via the existing Google Analytics property.)
      PUBLIC_GOOGLE_SITE_VERIFICATION: envField.string({ context: 'client', access: 'public', optional: true, default: '' }),
      // --- SEO / IndexNow (Bing, which feeds ChatGPT search and Copilot, Yandex and the rest) ---
      // The key every domain serves at /<key>.txt (src/pages/[key].txt.ts) and the payments
      // robots.txt allows; `npm run indexnow` (scripts/indexnow.mjs) submits the sitemaps' URLs
      // with it. 8 to 128 characters: letters, digits and "-". The key is public by design;
      // `access: 'secret'` only makes it a runtime read (a restart that reloads .env, no rebuild).
      // Unset: /<key>.txt answers 404 and the script refuses to run.
      INDEXNOW_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Bing Webmaster Tools' user code (32 hex characters, from "Add & verify site" > "XML File"):
      // every domain serves it in /BingSiteAuth.xml (src/pages/BingSiteAuth.xml.ts), which is how
      // Bing verifies each of the three sites. Public by design, a runtime read like INDEXNOW_KEY;
      // keep it set, or the sites stop being verified. Unset: the file answers 404.
      BING_SITE_AUTH: envField.string({ context: 'server', access: 'secret', optional: true }),
      // --- Organization wallet proofs (src/lib/wallet-proof-env.ts) ---
      // The mainnet nodes a wallet proof reads the chain from: NEAR's JSON-RPC (is the signing key a
      // full-access key of the account?), Aptos's and Movement's REST API (the account's
      // authentication key) and Starknet's JSON-RPC (the account contract checks its own
      // signature). Public endpoints by default; point them at a provider's when the public ones
      // rate-limit. Runtime reads, no rebuild.
      WALLET_PROOF_NEAR_RPC_URL: envField.string({ context: 'server', access: 'secret', optional: true, default: 'https://free.rpc.fastnear.com' }),
      WALLET_PROOF_APTOS_RPC_URL: envField.string({ context: 'server', access: 'secret', optional: true, default: 'https://api.mainnet.aptoslabs.com/v1' }),
      WALLET_PROOF_MOVEMENT_RPC_URL: envField.string({ context: 'server', access: 'secret', optional: true, default: 'https://mainnet.movementnetwork.xyz/v1' }),
      WALLET_PROOF_STARKNET_RPC_URL: envField.string({ context: 'server', access: 'secret', optional: true, default: 'https://starknet-rpc.publicnode.com' }),
      // --- Discord link (Settings > Discord; src/lib/discord-env.ts, src/lib/discord-link.ts) ---
      // The Discord application that adds the bot to a merchant's server: its public client id
      // and its OAuth2 secret. Its redirect must list <PUBLIC_BETTER_AUTH_URL>/api/integrations/
      // discord/callback. The bot's link endpoint (it runs on the same VPS) and the secret both
      // sides sign its requests with (at least 32 characters, the bot's own value). Linking is
      // off (the routes answer 503, Settings draws no Discord section) while the id, the client
      // secret or the link secret is missing. Runtime reads, no rebuild.
      DISCORD_CLIENT_ID: envField.string({ context: 'server', access: 'secret', optional: true }),
      DISCORD_CLIENT_SECRET: envField.string({ context: 'server', access: 'secret', optional: true }),
      DISCORD_BOT_LINK_URL: envField.string({ context: 'server', access: 'secret', optional: true, default: 'http://127.0.0.1:3800' }),
      DISCORD_BOT_LINK_SECRET: envField.string({ context: 'server', access: 'secret', optional: true }),
      // --- Cosmos Explorer link (GET /api/explorer/account; src/lib/explorer/) ---
      // The explorer (explorer.cosmospay.lat) signs people in with Authentik as its own OAuth2/OIDC
      // client and reads their organizations, wallets and latest charges here with that access
      // token. The issuer is the explorer provider's, exactly as its tokens' `iss` says (with the
      // trailing slash: https://auth.cosmospay.lat/application/o/explorer/); its discovery document
      // names the signing keys. The client id is the explorer's, the tokens' `aud`. Both must be set
      // or the route answers 503 `explorer_link_disabled`. Runtime reads, no rebuild.
      EXPLORER_OIDC_ISSUER: envField.string({ context: 'server', access: 'secret', optional: true }),
      EXPLORER_OIDC_CLIENT_ID: envField.string({ context: 'server', access: 'secret', optional: true }),
    },
  },

  vite: {
    // Serve the statically-exported docs at /docs during `astro dev` (see comment above).
    plugins: [cosmosDocsDevStatic(), cosmosPageDates()],
    server: {
      // Hosts allowed to reach the dev server. Without this, Vite rejects
      // requests whose Host header isn't localhost (e.g. when the dev server is
      // proxied behind the dev.cosmospay.lat domain) with a "host not allowed" error.
      allowedHosts: ['dev.cosmospay.lat', 'cosmospay.lat', 'www.cosmospay.lat', 'payments.cosmospay.lat'],
      // Generated folders the dev server never needs to reload for: the docs export (served from
      // disk by cosmosDocsDevStatic), the docs project's build output, this app's own and the
      // Prisma client (`generated/`, rewritten by every `prisma generate`; a schema change needs a
      // restart anyway). Each build rewrites files there, and in a OneDrive folder the watcher's
      // own reads made OneDrive touch them again, so a watched one kept firing change events: the
      // dev server stayed busy on about two cores for hours and every page took seconds more.
      // The whole docs project too: `npm run build` rewrites its `src/` (the portal UI it copies)
      // and `content/` (the generated SDK and API pages), and nothing of the app imports from it.
      watch: {
        ignored: ['**/docs/**', '**/docs-static/**', '**/dist/**', '**/generated/**'],
      },
      // Vite answers a CORS preflight itself, before the app's middleware, and without
      // Access-Control-Allow-Credentials, so in `astro dev` the browser refused every credentialed
      // cross-origin call that needs one (the company site signing out on the platform). Let the
      // preflight through to src/middleware.ts, which answers it as production does. The origins are
      // Vite's own default (localhost and *.localhost), not the `cors` package's `*`.
      cors: {
        origin: /^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/,
        preflightContinue: true,
      },
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // bb.js must never be bundled: it starts its wasm worker relative to its own URL. The ZK
        // pages load it as native ESM from /zk/bb (src/pages/payments/zk/bb) (src/lib/zk/bb-loader.ts), so the
        // SDK's default `import("@aztec/bb.js")` resolves to a stub that says so.
        '@aztec/bb.js': fileURLToPath(new URL('./src/lib/zk/bb-stub.ts', import.meta.url)),
      },
    },
    // noir_js loads its wasm through `new URL(..., import.meta.url)`, which dependency
    // pre-bundling breaks in dev; the production build handles it as an asset.
    optimizeDeps: {
      exclude: ['@noir-lang/noir_js', '@noir-lang/acvm_js', '@noir-lang/noirc_abi'],
    },
    // nodemailer is a server-only, runtime dependency (used by src/lib/mailer.ts for
    // every email this app sends). Keep it external so the SSR build doesn't try to bundle it and
    // it's `require`d at runtime instead; install it with `npm install` for email to work.
    ssr: {
      external: ['nodemailer'],
    },
  },

  adapter: node({
    mode: 'standalone',
  }),
  output: 'server',

  // Every page's CSS goes inside its HTML. Lighthouse found the stylesheets of the public pages
  // (about 22 KB compressed on payments and the company site) blocking the first paint by 0.2 to
  // 1.1 s on a mobile connection: one more round trip after the HTML, which is not edge-cached
  // (src/lib/hosts.ts). Inlined, the first paint needs only the document. The cost is those bytes
  // again on each page load, since an inline stylesheet is not cached apart from its page.
  build: {
    inlineStylesheets: 'always',
  },

  security: {
    checkOrigin: false,
    // Astro takes Request.url's host from the Host header only for these domains; for any other
    // it falls back to the server's own address. The middleware routes by hostname
    // (src/lib/hosts.ts), so without them every request behind nginx looks like localhost and
    // lands on the platform, and the site and payments pages redirect to themselves.
    allowedDomains: PUBLIC_DOMAINS.map((hostname) => ({ hostname })),
  },

  integrations: [react()],
});