# CLAUDE.md

Guidance for Claude Code when working in this repository (Cosmos Pay developer platform:
Astro SSR portal + its own REST API under `src/pages/api/`).

## Commands

```bash
npm run dev               # astro dev --host; predev runs `prisma migrate deploy` + scripts/ensure-docs.mjs
npm run dev:mock          # the portal on sample data: no Postgres, Authentik or Payments API (src/lib/mock;
                          #   `-- --role user|support|admin|owner --plan starter --fresh --latency 800 --port N --auto`)
npm run build             # prisma generate -> docs:build (Fumadocs export into public/docs) -> astro build
npm run build:app         # prisma generate -> embed:build -> og:build -> brand:build -> astro build: no docs build (563 pages on 8
                          #   workers), docs/ untouched; enough to check a change outside the docs
npm start                 # node dist/server/entry.mjs; prestart runs ensure-docs. Production runs under PM2
npm test                  # = test:unit (node:test over tests/unit/**/*.test.ts; no DB, no astro:env),
                          #   4 files at a time: as fast as one per core, without holding them all
npm run test:smoke        # boots dist/ and makes one real request; catches broken external imports
npm run check:openapi     # fails if any src/pages/api route is missing from this app's OpenAPI document
npm run check:api-spec    # fails if docs/openapi.json differs from the community server's spec
                          #   (OPENAPI_SRC, else the sibling checkout; exits 0 when neither exists)
npm run docs:api          # regenerates docs/openapi.json + the API pages inside docs/
npm run embed:build       # bundles src/embed into public/embed/cosmos-pay.js (run by build and predev)
npm run og:build          # draws every indexable page's share card per language into src/assets/og
npm run brand:build       # makes /brand's logo SVGs and PNGs, phone PNGs, palette and kit ZIP into public/brand/kit
                          #   (run by build, build:app, predev and dev:mock; about a second)
                          #   (run by build, build:app and predev; redraws only what changed)
npm run db:migrate        # prisma migrate dev (db:deploy = migrate deploy, db:generate, db:push)
npm run sync:route        # re-points every APISIX route's upstream at COSMOS_API_URL, no restart
npm run export:wallet-data # dumps the retired wallet tables to JSON for the community server
npm run keys:orphans      # dry run: API keys held by someone no longer in the organization their label names;
                          #   `-- --revoke` revokes them (Discord links' keys are listed for an unlink instead)
npm run indexnow          # dry run: the live sitemaps' URLs IndexNow would get; `-- --submit` sends
                          #   them (`--since <date>`, `--only site,payments,dev`, `--list`)
```

## Mock mode (views without a backend)

`npm run dev:mock` (`scripts/dev-mock.mjs`) starts `astro dev` with `COSMOS_MOCK=1`: the middleware
signs every visitor in as a sample account and answers every `/api/*` request from an in-memory
store (`src/lib/mock`), so the views can be worked on with no database, no Authentik and no
Payments API. The pages that read the database on the server (`dashboard.astro`,
`onboarding.astro`, `invite/[token].astro`) read the same state through `mockBoot()` /
`mockInvite()` in `src/lib/mock/handlers/platform.ts`.

- **Dev server only**: `isMockMode()` also requires `import.meta.env.DEV`, so a production build
  ignores `COSMOS_MOCK` and can never hand out the sample owner session.
- **Options** (`npm run dev:mock -- ...`): `--role` (default `owner`, which shows every staff and
  admin view), `--plan` (default `growth`), `--fresh` (no organization yet: the onboarding),
  `--latency <ms>` (to look at the skeletons), `--port`, and `--auto` (the real `npm run dev` when
  the database and the Payments API both answer, mock mode otherwise).
- **Data**: seeded deterministically (the same rows on every start), testnet rows for the sandbox
  and mainnet rows for production, and kept on `globalThis`, so what is created or deleted survives
  a hot reload and is gone after a restart. Sign-out works (a `cosmos-mock-signed-out` cookie) and
  `/login` signs back in. `/invite/<token>` takes `expired`, `accepted`, `mismatch`, `seat_limit` or
  `invalid` as the token to show those states. Charges in local money ("QR charges") are one
  store, `src/lib/mock/fiat-requests.ts`, for the payer page (`/fiat/<id>` on the payments host)
  and the dashboard's Fiat > QR charges (`/api/onramp/p2p/payment-requests`, answered in
  `handlers/p2p-ramp.ts`): fixed ids per environment (production: open ARS with one method, open
  COP with three, paid, expired, cancelled; the sandbox: open, paid, expired, cancelled; plus the
  bank transfer's: `methods` both ways, transfer only and window only, a processing one, one paid by
  transfer with no transaction; the sandbox's open one answers a transfer 37 cents above its
  amount). An open one turns paid 20 s after its first session; after a bank
  transfer is started it reads processing 8 s later and paid 20 s later (the DNI 99999999 answers
  503 `transfer_unavailable`); one created in the dashboard does the same by itself (it opens on the
  local payer page too), and a session opens the marketplace's sandbox window. The transfer to a
  verified person inside the page (`p2pDirect`, `src/lib/mock/fiat-direct.ts`) has two demos:
  `cqrdemoarsdirect00000013` (bank transfer or direct; a returning payer, identity done, two saved
  accounts, the Brubank one's orders end disputed) and `cqrdemoarsdirectnew00014` (direct only; a new
  payer who walks every step). Any email signs in (one starting with `ready` is the returning payer
  anywhere, `rejected` ends the identity check rejected); the code is any 8 letters and digits but
  00000000; the phone 1111111111 answers `phone_taken`; the texted code is 1234; the ID step reads
  `review` 10 s after it starts and done 10 s later. An order is `matching` for 8 s, then `pay` (30
  minutes to transfer), `confirming` once the payer says they transferred (the charge processing) and
  `completed` 12 s later (the charge paid). A charge created in the dashboard in pesos takes it too.
  The organization's
  bank-transfer account (`/api/onramp/transfer/account`, `src/lib/mock/transfer-account.ts`) has a
  fixture per status by organization and environment; the sandbox's Andes Commerce is none, and
  activating it goes pending, then approved 20 s later.
- **One handler module per area** (`src/lib/mock/handlers/`: `platform`, `payments`, `swaps`,
  `fiat-admin`), each exporting `routes` built with `route()` from `src/lib/mock/http.ts`, typed
  against the interfaces in `src/lib/cosmos.ts`. Shared identities (organizations, their wallets,
  customers) are in `src/lib/mock/shared.ts`. A request with no mock answers 404 naming the path
  and logs `[mock] no mock for ...`: **a new API route or a changed response shape gets its mock
  in the same change**, or the view breaks in mock mode.
- **All three domains run locally**, on their own `*.localhost` names on one port (the script sets
  `PUBLIC_BETTER_AUTH_URL`, `PUBLIC_SITE_URL` and `PUBLIC_PAYMENTS_URL` to
  `http://{dev.,,payments.}cosmospay.localhost:<port>`; `localhost:<port>` still serves the
  platform), so the payments site, the company site and the dashboard link to each other here.
  `PUBLIC_GA_ID` is emptied and the embed is rebuilt with those origins on every start.
- **The gateway the payments pages call from the browser is mocked too**
  (`src/lib/mock/gateway.ts`, at `<payments origin>/mock-gateway`, the mock's
  `PUBLIC_PAYMENTS_API_URL`): the hosted checkout's public read, events and payer transaction for
  the dashboard's sample payment links (so a link opens on the local checkout, and what the payer
  does there shows on the payment's view), and the public swap pages' calls, forwarded to the swap
  routes below. The middleware answers `/mock-gateway/*` before routing, on any host. The private
  checkout (`/zk/{id}`, `/v1/zk-checkout/*`) is not mocked.
- **Swaps are never mocked, not even here** (product owner, 2026-11-04: "no uses mock en ningún
  momento para los swaps, esos deben ser reales"). `src/lib/mock/real-swaps.ts`: every swap call
  (same-chain, cross-chain and USDT0: token list, routes, quote, open, read, submit, deposit) from
  the dashboard and from the public pages goes to the real gateway (`COSMOS_MOCK_SWAP_GATEWAY`,
  production's by default) with the shared public key of the call's environment, server to server
  (the gateway sends no CORS for localhost). Quotes are real prices, a swap is a real unsigned
  transaction a wallet can decode and sign, or a real deposit address. The swap lists, the swaps'
  activity series and the admin's swap lists hold only the swaps opened here (kept in the mock
  store with their read token, which never reaches the browser); nothing sampled. With no real
  organization behind the sample account the gateway charges the public consumer's rate, so in
  mock mode `/swaps` does not swap as the visitor's organization (`accountSwaps`) and the
  dashboard's form waits for the quote to name the rate (`publicSwaps`).
- Wallet proofs are not checked in mock mode (a challenge is issued, any proof over it is taken), and nothing else reaches a chain: QR codes are PNG
  drawings that encode nothing, and the other transactions and XDRs (payment links, liquidity,
  private payments) are sample strings.
- **The Discord link can run live** (`src/lib/mock/discord-live.ts`): with `DISCORD_CLIENT_ID`,
  `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_LINK_SECRET` and `COSMOS_MOCK_DISCORD_KEY` (a real `dv_` or
  `prod_` key from a real platform) in the shell or `.env`, "Connect Discord" goes through the real
  Discord application, and the callback hands that key to the real bot (`DISCORD_BOT_LINK_URL`,
  default `http://127.0.0.1:3800`) and lists the real server. Nothing is minted (the key is the one
  given, links only in its environment); an unlink tells the bot. The application must list
  `http://localhost:<port>/api/integrations/discord/callback` as a redirect. Without them the
  sample flow links a made-up server at once.

## Languages: seven, everywhere

- **The product speaks English, Spanish, Portuguese, French, German, Hindi and Simplified Chinese**
  (`en es pt fr de hi zh`) on every surface: the platform's catalog (`src/lib/i18n/messages/*.ts`,
  the languages and their flags in `src/lib/i18n/locales.ts`), the payments catalogs
  (`src/lib/payments/i18n.ts`, `landing-i18n.ts`, the guides' `src/lib/payments/learn/<lang>.ts`), the embed (`src/embed/i18n.ts`), Open Graph
  locales (`src/lib/seo/lang-urls.ts`), the company site's search titles (`src/lib/seo/site-meta.ts`),
  `BackToTop.astro` and `src/lib/geo.ts`. A new language goes into all of them. The docs (Fumadocs) stay in five.
- **Nothing on screen is hardcoded English**: every label, placeholder, aria-label and example value
  comes from the catalog (`ui.*` for shared bits such as close, search and select; `dash.examples.*`
  for sample data in placeholders). **Never build a plural with a suffix** (`{s}`): give the
  singular and the plural their own strings (`atLimitOne` / `atLimit`).
- **Every catalog mirrors English key for key** with the same `{placeholders}` and no empty string:
  `tests/unit/dashboardI18n.test.ts` (the platform), `paymentsI18n.test.ts` (the gateway and its
  guides) and `embedI18n.test.ts` enforce it. URLs are not copy: links live in the components (`NAV_LINKS`), not the catalogs.
- **The browser downloads one catalog, the page's language** (`src/lib/i18n/index.tsx`): each
  language is its own chunk, the one `<html lang>` names loaded before the islands hydrate (keep
  it equal to the islands' `lang`, or they wait for theirs), another one when it is picked
  (`setLang` waits for it). The server holds all seven. Never import
  `@/lib/i18n/messages/index` from client code: it bundles all seven (about 150 KB compressed)
  into every page.

## Writing rule: no em dashes

The product owner forbids the em dash (U+2014) in every context: UI copy in every language,
code comments, docs, commit messages and pull requests. Use a full stop, comma, colon,
parentheses or a conjunction; never an en dash or a spaced hyphen in its place (en dashes stay
only in numeric ranges). An empty table cell shows "-" or a word. Page titles separate with
" | ". The SDK's generated reference (`docs/content/docs/sdk/`) has none in its prose since the
SDK dropped them from its llms guides and public JSDoc (2026-12-14; its code samples may still
carry one): fix any that comes back in the SDK, then regenerate. The API reference
(`docs/openapi.json`, `docs/content/docs/api/`) has none since the community server dropped them
from every message and spec text (2026-10-25); a regenerated spec that brings one back is a server bug.

## Standing rules from the product owner (check every UI change against them)

These were said more than once; breaking one is a bug, whatever the task was.

- **No empty-state text anywhere** (2026-10-26, repeated 2026-10-27): no "No X yet", "Nothing
  here", "Add one to…" or similar in a table, a list inside a detail, a menu, a card or a form
  field. An empty table or list is its empty rows (`FillRows`, whose `empty` is only for a load
  error); a select with nothing to choose is disabled; a menu shows nothing. Only a load error or
  a record that does not exist is said. Before finishing, grep the dashboard for
  `className="empty"`, `notif-empty` and `empty={` and keep only load errors and not-found.
- **A private account is an account on the token's contract** (2026-10-27): never list a public
  wallet as one (the table reads the chain and shows only registered accounts). Adding one asks
  for the customer's signatures (the key transaction, then the register) and saves nothing to the
  customer before the contract has it. An account already on the contract is a private account
  already (the contract keeps one per Stellar account): it is added with no signature, whatever
  key root registered it. **More than one private account per address** (product owner,
  2026-10-27) are **sub-accounts**: a new Stellar account the address creates and funds (2 XLM)
  and whose only signer is the address (its own key at weight 0), registered on the token; the
  address signs everything (`src/lib/zk/sub-accounts.ts`). Never change the contract for it.
  Balances show only after the customer's signature,
  every time (no key is kept or stored).
- **One key root for private accounts**: the confidential key comes from the signed key
  transaction (any wallet, a signed XDR), in the dashboard and first at the checkout. An account
  registered under another root cannot be opened in the dashboard, so never add another
  derivation (or change the key transaction's bytes) without a way for existing accounts.
- **No plain-text explanations or bare references** (2026-10-27): a warning or a decision in a
  dialog is a component (the `.zka-exists` warning panel, choice cards as radio buttons), never a
  paragraph; a sequence is a list with who does each step; every address, transaction or contract
  shown is a link (`AddressLink` / `TxLink`: explorer, copy, preview), and `fmtNodes` puts
  links inside translated sentences. Load the design skills (frontend-design, design-taste-frontend) for UI work, and follow
  `DESIGN.md` (the web's design pattern: colour roles, the type scale and its floor, space, shape,
  components, touch targets, motion, copy and accessibility; the owner's rules here win over it).
- **A wallet is connected only to sign a swap** (product owner, 2026-11-06: "every compatible
  wallet, from the Stellar Wallets Kit to MetaMask"): the swap screens (same-chain, cross-chain
  deposits, USDT0) and the liquidity operations list every wallet the browser has and sign or send
  with the one picked (`WalletSign`, below). Everywhere else people hand over a signed XDR (private
  accounts, the organization's Stellar wallet proof). Cosmos Pay is non-custodial: no key or key
  material of anyone's is stored, client or server.
- **Every list is the Payments table** (figures first, filter bar with the view's buttons, a row
  that opens its detail, icon actions and a "⋮" menu with every action, empty rows, pages),
  **long forms go in steps** (`FormSteps`), **every create opens a modal** copied from an
  existing one, and **every delete asks first** (`ConfirmModal`). The details are under "The
  institutional skin" below.
- **Never name a provider** (product owner, 2026-11-03: "no deben saber quiénes son nuestros
  proveedores"): no copy a customer reads names the services Cosmos Pay is built on: NEAR Intents
  (and 1Click), LayerZero (and LayerZero Scan), Jupiter, Kuru Flow, OpenZeppelin, BlindPay,
  Trustless Work, El Dorado (the P2P marketplace) and Koywe (the bank-transfer rail). The landing, the company site, the dashboard, the guides, llms.txt, the JSON-LD
  and the docs home say what happens instead: a cross-chain swap, the USDT0 bridge and its fee,
  Solana's or Monad's market (the dashboard's route labels: "Solana DEX", "Monad DEX",
  "Cross-chain", "USDT0 bridge"), a confidential token on Stellar, a deposit address made for the
  swap. The only exceptions are the terms of service and the privacy text, where the law requires
  the third parties to be named (`src/lib/site/terms.ts`). Code, comments, identifiers and the
  platform admin's views (staff only) keep the real names. The SDK and API reference under
  `docs/content/docs/{sdk,api}` are generated from the SDK and the community server's spec; their
  prose names none since 2026-12-14 (only identifiers such as `blindpayId` or `'jupiter'` do):
  a name that comes back is fixed there, then regenerated. A guide cites no provider's page as its source.
  Data reaches the pages too: an asset preset whose issuer is a provider (USDB, BlindPay's test
  stablecoin) has `issuerName: null` in `src/lib/stellar-assets.ts`, so the network pages and the
  pickers show its code and issuer account only. `tests/unit/noProviderNames.test.ts` checks every
  catalog in every language, the presets and every page's Markdown (all but `/tos`).
- **A table with a delete selects several rows** (2026-10-27): `components/BulkSelect.tsx`, a
  checkbox first in each row (disabled, with the reason, where the row cannot go: a settled
  payment) and one in the head for the page; while rows are selected the filter row shows how many,
  "Delete selected" and "Clear selection" in place of the create button, and the delete confirms
  with the names before it runs (`useBulkDelete`). Payments, customers, products, webhook endpoints
  and private accounts have it; a new deletable table gets it too.

## Three domains, one app

| Domain | Area | Pages |
| :--- | :--- | :--- |
| `cosmospay.lat` | `site` | `src/pages/site/`: landing, `/pricing`, `/swaps`, `/tos`, `/about`, `/brand` |
| `dev.cosmospay.lat` | `dev` | everything else in `src/pages/`: `/login`, dashboard, onboarding, invite, kyc, `/docs`, `/swagger`, `/api/*` |
| `payments.cosmospay.lat` | `payments` | `src/pages/payments/`: `/` home, the content pages `/integrations`, `/use-cases`, `/security`, `/fees`, `/compare`, `/faq`, the network pages `/arc`, `/monad`, `/solana`, `/stellar`, the guides `/learn` and `/learn/{slug}`, `/{id}` hosted checkout, `/fiat/{id}` a charge in local money, `/pay` SEP-7 handler, `/contact` (the contact form's POST), `/preview/{design}` |

One build, one process, one Better Auth. `src/middleware.ts` applies `routeRequest` from
`src/lib/hosts.ts` (fully covered by `tests/unit/hosts.test.ts`) before any database work:

- **A route renders only on its own domain.** Elsewhere it is a 301 to its owner with the query
  (308 for non-GET); a path nobody owns is a 404 on `site` and `payments` and passes through
  on `dev`. **A new top-level platform route belongs in `DEV_PREFIXES`**, or the other
  domains answer 404 for it instead of redirecting. A new site or payments route needs its
  entry in `ownerOf` and a page under its mount.
- **`/site` and `/payments` are internal mounts**, reached by a rewrite (`next(url)`), never
  by address: asked directly they redirect to the public URL. Inside those pages
  `Astro.url` is the internal path; use `Astro.locals.publicPath` (and `Astro.locals.area`)
  for anything public, as `CosmosLayout` does for canonical URLs.
- **The origins are `PUBLIC_SITE_URL`, `PUBLIC_BETTER_AUTH_URL` (the platform) and
  `PUBLIC_PAYMENTS_URL`**, inlined at build. An unknown host (IP, health check, smoke test) is
  the platform. Links that may render on another domain than their target are absolute, from
  `src/components/cosmos/lib/constants.ts`.
- **The same three hostnames are `security.allowedDomains` in `astro.config.mjs`.** Astro takes
  the request's host from the Host header only for those; any other host becomes the server's
  own address. Without them every request behind nginx is the platform and the site and
  payments pages answer a 301 to themselves (v0.9.0 shipped like that). `npm run test:smoke`
  asks each trusted host for `/pricing` and fails on a redirect to itself.
- **Static files skip the middleware** (the Node adapter serves `dist/client` first), so they
  answer on every domain. Fine for assets; the docs export under `/docs` is kept to the
  platform domain by nginx (README → nginx).
- **`robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`, `auth.md`, `/.well-known/security.txt`,
  `/.well-known/api-catalog`, `/.well-known/agent-skills/index.json`, `/.well-known/stellar.toml`, Bing's `/BingSiteAuth.xml` and the IndexNow key file are
  per-domain endpoints** (`SHARED_PATHS`
  in `hosts.ts`, their content in `src/lib/seo/`, all pure and tested); never add them to
  `public/`. `stellar.toml` (SEP-1) answers on the company site only, a 404 elsewhere: the wallet's
  recovery servers name cosmospay.lat as their home domain. It documents the organization and never
  lists a `SIGNING_KEY`, a `WEB_AUTH_ENDPOINT` or accounts (`stellarToml` in `well-known.ts` says why). robots.txt carries a `Content-Signal` line on every domain; its `ai-train` value is
  the product owner's decision
  (`AI_TRAIN` in `src/lib/seo/robots.ts`, "yes" until they say otherwise). The company site's
  robots.txt closes `/wallet/` (the web wallet, an app) to `*`, and gives the crawlers that draw
  link previews (`LINK_PREVIEW_AGENTS`: Twitterbot, LinkedInBot, Facebook's, Slack's, Discord's,
  Telegram's, WhatsApp's) a group of their own that opens it, so a shared wallet link keeps its
  card; the payments domain names none of them, keeping payment links out. The payments robots.txt
  blocks everything but its pages, so every file those pages load (`/_astro/`, `/fonts/`,
  `/media/`, `/brand/`, `/embed/`, icons, share images) needs its `Allow` there, or Google renders
  them unstyled. Each indexable page (and its `.md`) is open at its address, with **any query
  string** and at its trailing-slash form (`pageAllowRules`: `/faq$`, `/faq?`, `/faq/$`, `/faq/?`),
  because assistants and newsletters share links with `?utm_source=` and the slash form is a 301
  a crawler must follow; payment links, `/pay`, `/preview`, `/zk`, `/contact` and everything else
  stay out (`tests/unit/seoRobots.test.ts` reads the file as Google does). The platform's sitemap
  is an index of the docs' own `/docs/sitemap.xml`.
- **Every link to a docs page is its trailing-slash address** (nginx 301s the slashless form):
  `DOCS` is `<platform>/docs/` and a page is `docsHref("/api")` (`constants.ts`), or
  `docsLink(root, path)` / `docsRoot(dev)` in pure code (`src/lib/urls.ts`; files such as
  `llms.txt` keep their name). Never write `${DOCS}/x`. `npm run test:smoke` fails on a slashless
  docs link in any page of either sitemap (and in the docs pages it reads), `build-docs.mjs` on one
  in any exported docs page, the Markdown and llms tests on one in the builders.
- **Every indexable page of the company site and the gateway is also Markdown**, for assistants
  and agents, as the docs are. **The scheme:** the page's address with `.md` (`/pricing.md`,
  `/learn/accept-usdc-payments.md`; the home's is `/index.md`), each language at `?lang=` as for the
  page (English bare; `?lang=en`, a case variant, a language the page is not written in and an
  uppercase path are a 301 to the one address), `text/markdown; charset=utf-8` with
  `Link: <the page>; rel="canonical"`, served by `src/pages/[...page].md.ts` (`markdownRequest` in
  `src/lib/seo/page-markdown.ts`, scheme in `src/lib/seo/markdown-urls.ts`) on the host whose page
  it is: `hosts.ts` routes a `.md` path like its page (a 301 from the other hosts, a trailing slash
  a 301 too), and the company's `/swaps` has none (its canonical is the gateway's). `/llms-full.txt`
  (`src/lib/seo/llms-full.ts`) is every indexable page of that host in English in one file, each
  under `## <title>` with its address, in sitemap order (`src/lib/seo/indexable.ts`, which the
  sitemap reads too); the platform's redirects to the docs' own. Every page names its version in
  `<link rel="alternate" type="text/markdown">` (both layouts), both llms.txt files link them, and
  the payments robots.txt `Allow`s each `.md` path and `llms-full.txt`. A GET or HEAD of the page
  itself whose `Accept` names `text/markdown` at least as high as `text/html` (`prefersMarkdown`;
  browsers never name it) gets the same Markdown in place (`private, no-cache`, with
  `Content-Location`), so those pages' HTML carries `Vary: Accept`. **The Markdown is built from
  what each page renders, never scraped:** `src/lib/seo/site-markdown.ts` and `payments-markdown.ts`
  walk a page's sections in its order, reading the same catalogs and data as its components
  (`landingContent` in `src/lib/payments/landing-content.ts`, the pure part of the gateway's
  `landingData`; `marketing/data.ts`; `src/lib/site/about.ts` and `terms.ts`;
  `src/lib/public-swaps.ts`; every rate from `plans.ts`). A new section, page or list on one of
  these pages goes into its builder too: `tests/unit/seoMarkdown.test.ts` and `seoLlmsFull.test.ts`
  check every registered page in every language (its title and address, its sections, links in the
  page's language, the rates of `plans.ts`, no "coming soon" beside protected payments, no em dash).
- **Agent discovery** (Cloudflare's Agent Readiness check, 2026-11-01). Every indexable page of the
  company site and the gateway answers an RFC 8288 `Link` header (`src/lib/seo/link-headers.ts`,
  added by the middleware through `responseHeaders`): the host's `/llms.txt` (`describedby`), the
  API catalog (`api-catalog`; the catalog's own route keeps its Link to itself), the docs' OpenAPI
  document (`service-desc`) and root (`service-doc`), the host's sitemap (`sitemap`) and the
  Markdown version its `<link rel="alternate" type="text/markdown">` names (`npm run test:smoke`
  compares the two on every sitemap page). `/auth.md` (`src/lib/seo/auth-md.ts`, every domain,
  `text/markdown`, linked from both llms.txt files and allowed in the payments robots.txt) tells an
  agent how to authenticate: an API key a person creates in the dashboard (`Authorization:
  Bearer`, `dv_` / `prod_`, scopes), never the person's password; or the shared public key, with
  `X-Record-Token` for its own records; webhooks signed with HMAC-SHA256; and, plainly, that there
  is no OAuth flow for agents. Each statement was checked against this repository and the
  community server: change the file with the code it describes.
  `/.well-known/agent-skills/index.json` (`src/lib/seo/agent-skills.ts`, Agent Skills Discovery
  draft v0.2.0) lists the public skill, `CosmosPay/CosmosPay-Skill`, at a pinned commit: its
  SKILL.md's address there, the SHA-256 of those bytes and the frontmatter's name and description;
  move the four together when the skill changes. **Never publish an MCP server card, an A2A agent
  card, OAuth authorization-server or protected-resource metadata, or WebMCP tools** until the
  product has them: the readiness check lists them, and each would be a false claim today.
- **IndexNow** (Bing, which also feeds ChatGPT search and Copilot, Yandex and the rest) learns
  about new and changed pages from `npm run indexnow` (`scripts/indexnow.mjs`, helpers in
  `src/lib/seo/indexnow.ts`, tested): it reads each domain's live sitemap (following the
  platform's index into the docs), keeps the URLs on that host (`--since` keeps those whose
  lastmod is on or after a date) and, with `--submit`, posts them to `api.indexnow.org` in
  batches of at most 10,000. Dry run without it. Each domain proves the submission with its key
  file, `/<INDEXNOW_KEY>.txt` (`src/pages/[key].txt.ts`): `hosts.ts` lets any path of a key's
  shape through on every domain (`isKeyFilePath`, since the key is only known at runtime) and the
  route answers 404 for any other name or without a key; the payments robots.txt `Allow`s that
  one file. `INDEXNOW_KEY` is public by design; `access: 'secret'` only makes it a runtime read.
  The script refuses to run without it, and `--submit` skips a domain whose key file does not
  answer with the key (IndexNow would answer 403) or whose origin is not public https.
  **On the VPS, read the sitemaps from the app itself**: `--sitemaps-from http://127.0.0.1:4321`
  (or `INDEXNOW_SITEMAPS_FROM`) fetches each sitemap there with its domain as the Host header.
  Through Cloudflare the server's own requests for the sitemaps answered 403 (2026-11-05: that
  release's submit sent nothing, while a workstation got 200); the key file is still checked at
  the public address, as the engines read it.
- **A site or gateway page has one address per language**: asked with a trailing slash, a GET is
  a 301 to it without (`routeRequest`), and a `?lang=` the pages do not take as written (`ES`,
  `pt-BR`, `xx`, twice) is a 301 to the language it names, or to the bare path
  (`normalizeLangQuery`, other parameters kept byte for byte). **English is the bare path**: on an
  indexable page (`isLanguagePage` in `hosts.ts`) `?lang=en` is a 301 to the bare path too, and
  the bare path always renders English. A visitor whose language cookie (`cosmospay-lang`) or,
  without one, Accept-Language names another language **the page is written in**
  (`pageLanguages` in `src/lib/seo/lang-urls.ts`: `/tos` is English and Spanish, so a French
  browser stays on it) gets a 302 from the bare path to `?lang=<code>` (`langRedirect`): only for
  GET, never for a crawler (none sends Accept-Language, and a crawler user agent is excluded
  too), never from an address that already names a language (so never a loop), never on the
  noindex pages (payment links, `/pay`, `/preview`, `/zk`, `/contact`), which still resolve
  ?lang → cookie → Accept-Language → en in place and keep `?lang=en`. The cookie is set by the
  nav's language switcher and by a GET of an indexable page's `?lang=<code>` address (not for a
  crawler, only when it changes), so a visitor who lands on a language from a search result stays
  in it; every address still has one language, since a bare path is only ever redirected, never
  rendered in another. A cookie saying `en` keeps a visitor on English. **Every link keeps the
  page's language**: on a page in another language than English, a link to an indexable page of
  either host carries `?lang=<code>` (`localizeHref`; anchors and other parameters kept, English
  and pages not written in that language left bare, the docs, noindex pages and other sites
  untouched). The nav and the footer go through `langHref` / `localHref` / `homeFor` /
  `pricingFor` (`constants.ts`, with `useLang()`), the gateway's pages through `landingData().href`
  (its `links`, `pageLinks` and `PRICING` come localized), the About page through `langHref`; a
  new link to one of those pages goes through one of them too. The middleware adds
  HSTS (https origins, no includeSubDomains), `Referrer-Policy`, `charset=utf-8` on HTML and
  `Vary: Accept-Language, Cookie` only where those headers decide the answer: a bare indexable
  page asked with GET (its 200 and its 302, which is also `Cache-Control: private, no-cache`) and
  the noindex pages; an address that names its language and a bare page asked without GET do not
  vary (`src/lib/seo/response-headers.ts`).
- **Google Analytics runs only on the company site's indexable pages** (privacy, 2026-11-01):
  `PUBLIC_GA_ID` loads gtag.js through `CosmosLayout` only where `analyticsEnabled`
  (`src/lib/analytics.ts`) says so: `area === "site"`, not noindex, a page of
  `indexablePages("site")`. Never on the platform (the dashboard and its search filters,
  `/invite/<token>`, the KYC returns, onboarding, `/swagger`), the gateway (payment links, `/pay`
  with its URI, private checkouts) or the docs, whose addresses can carry tokens, queries or
  personal data. As defence in depth the snippet (`analyticsSnippet`) reports `page_location` and
  `page_path` with `lang` as the only query parameter and no fragment, and `page_referrer` without
  either. `tests/unit/analytics.test.ts` runs the snippet and checks where it may load; a new
  layout or page type never adds its own tag.

### One auth for all three domains

- Better Auth runs here and its session cookie stays **host-only on the platform domain**.
  Do not scope it to the parent domain (`crossSubDomainCookies`): it would travel to every
  `*.cosmospay.lat` host (the gateway, Authentik, the wallet landing). Pages on the company
  site get `Astro.locals.user` only when served from the platform's own host (local single-host
  setups); otherwise `useDevSession` asks the platform's `/api/nav-session` with the visitor's
  cookie and the nav holds its skeleton (`sessionReady`) until it answers. That answer is the
  account's name, email and picture only, never the session or its token
  (`src/lib/nav-session.ts`), which is why the payments domain may read it too. The payments
  origin stays out of `src/lib/allowed-origins.ts` (an origin there is trusted with the whole
  session); the middleware gives it a credentialed CORS allowance (and preflight, Content-Type
  only) for a fixed list of calls in `src/lib/payments-session.ts` (tested): that GET, and the
  signed-in public swap page's organization list and swap quote / create / read-by-id / submit /
  deposit calls. Never a list of records, keys, settings, members or auth: add a route there only
  when a payments page needs it. Do not point the nav back at `/api/auth/get-session`. Mock mode mirrors this: only the platform's host knows the sample
  account on the server, so a mock sign-out shows on all three domains.
- **Sign-in happens on the platform domain only, and there is no sign-in view:** `startLogin()`
  navigates to `/login` there, which starts the Authentik flow on the server
  (`auth.api.signInSocial`) and answers 302 straight to Authentik, forwarding the state cookie.
  It renders something only when the provider cannot be reached (503). `next` must be a
  same-origin path (`src/lib/safe-next.ts`).
- **Authentik must list the callback of the host that serves `/login`:**
  `<PUBLIC_BETTER_AUTH_URL>/api/auth/callback/ak`: `https://dev.cosmospay.lat/api/auth/callback/ak`
  in production, `http://localhost:4321/api/auth/callback/ak` for the default local setup. A local
  multi-domain run on other hosts needs its own callback registered there, or Authentik answers
  "Redirect URI Error".
- Sign-out from the company site is a credentialed cross-origin call
  to `/api/auth/sign-out`: keep `https://cosmospay.lat` in `src/lib/allowed-origins.ts`.
  The payments domain may not make that call, so `startLogout()` there navigates to the
  platform's `/logout?next=<page>` (`src/pages/logout.astro`), which signs out on the server
  (`auth.api.signOut`, forwarding its cookies) and answers 302 back to the page, an absolute URL
  on one of the three origins (`safeReturnUrl`). A cross-site navigation (`Sec-Fetch-Site:
  cross-site`) is sent on without signing out, so another website cannot log a visitor out.
- **An Authentik sign-in links to an existing user by email only when Authentik says the address
  is verified** (`email_verified`). Never list `ak` in `accountLinking.trustedProviders`
  (`src/lib/auth.ts`): Better Auth links a trusted provider's sign-in by email whatever that flag
  says, so any Authentik account holding someone's address becomes them here. Accounts were taken
  over that way on 2026-10-11, while the Authentik provider identified users by email (`sub`) and
  let anyone sign up or switch to an address they did not own. The provider's `sub` is the
  Authentik user's UUID since 2026-10-31, and its `email` scope sends the `email_verified`
  attribute the enrollment's confirmation sets. The policy lives in `src/lib/auth-linking.ts`
  (tested): Better Auth also requires the user row here to be verified
  (`requireLocalEmailVerified`, left at its default; it is deprecated and the next minor makes it
  unconditional), which stops a row someone created first with a victim's unconfirmed address from
  receiving the victim's identity.
- **`account_not_linked` almost always means a second Authentik user with a known email**
  (2026-11-07): it gets a new UUID, the platform finds the email but not that subject, and refuses.
  Authentik's enrollment must refuse a known email (an expression policy on the prompt stages) so
  the person recovers their account instead. A failed sign-in lands on `/login/error`
  (`onAPIError.errorURL`, `src/pages/login/error.astro`): what happened and what to do in the
  visitor's language, sign in again, contact support, and the code. To re-link one person, point
  their `account` row (`providerId` "ak") at the subject Authentik sends now, in a transaction,
  after confirming in Authentik that the new user is them.

### The payments domain

- **The checkout reads its link from the payer's browser**:
  `GET ${PUBLIC_PAYMENTS_API_URL}/v1/payment-links/{id}` through the gateway's keyless route
  `<route>-payment-links` (GET/OPTIONS, CORS `*` without credentials, priority 15: any
  merchant's site reads it for the embedded checkout; `src/lib/apisix-keyless.ts`). The
  community server writes no CORS there; if it ever does, drop the plugin on that route, as on
  the SEP route, or browsers get two `Access-Control-Allow-Origin` headers and refuse it.
  Never proxy or server-render it: the community server budgets that `@Public()` read per
  client address, and this server would put every payer behind one.
- **`parsePaymentLink` (`src/lib/payments/payment-link.ts`) is the trust boundary**: every
  field is checked, the URI scheme must match the chain, the QR must be a PNG data URL; DOM
  writes are `textContent` or validated attributes, never HTML. A deadline (`expiresAt`) must
  be a readable date or null. Change `PaymentLink`, the
  parser and `tests/unit/paymentLink.test.ts` together with the server's entity.
- **`/pay` never hands a URI to the wallet on arrival.** The URI comes from the query string,
  which any site can choose; the page shows the whole request (issuer, network, `origin_domain`,
  callback host) and calls `requestPayment` only on the payer's click. `parseSep7Pay` refuses what
  it cannot describe AND what a wallet could read differently (a key given twice, a case variant,
  a key SEP-7 does not define), because the wallet gets the URI as received (its `signature`
  covers that exact string).
- **`EXPIRED` is not final** on the server; the page keeps reading expired links slowly and
  stops on paid, failed and cancelled (`nextPollDelay`).
- **A charge in local money ("charge with QR") has its own payer page, `/fiat/{id}`**
  (`src/pages/payments/fiat/[id].astro`, `components/payments/FiatCharge.astro`, vanilla
  `src/scripts/payments/fiat-request.ts`): a seller's QR for an amount in local money, paid with a
  local method in the P2P marketplace's secure window, which delivers the crypto to the seller's
  own wallet. The browser reads `GET /v1/payment-links/fiat/{id}` and opens a session with
  `POST /v1/payment-links/fiat/{id}/sessions` (both keyless under the payment-links route); the tab
  is claimed on the click and sent to the window with no opener, a blocked popup becomes a link to
  tap, and the page waits (reopen, change method; the session kept in sessionStorage) and polls
  until the server marks the charge paid from the marketplace's webhook. `src/lib/payments/fiat-request.ts`
  is its trust boundary (`parseFiatRequest`, tested): every field checked, and the window's URL
  followed only over https on `WIDGET_HOSTS`, the marketplace's own hosts (code, never copy: the
  marketplace is never named, `noProviderNames.test.ts`). Paid is final; expired and cancelled keep
  being read slowly (the money can still arrive). Copy in the payments catalog's `fiat` block.
  **Two ways to pay, the charge's `methods`** (`transfer`, `p2p`; absent from an older server means
  `p2p`): with both, the payer chooses first (bank transfer first, recommended); with one, the page
  goes straight to it. By bank transfer the payer types their CUIT/CUIL or DNI (check digit checked
  here and on the server), `POST /v1/payment-links/fiat/{id}/transfers` answers the deposit
  instructions (`parseBankTransfer`: the CVU's check digits too) and the page shows the exact
  amount, the alias and the CVU with copy buttons, the holder (the seller's name) and how long they
  hold. The amount is always the transfer's own, never the charge's: the server may add a few cents
  to tell two transfers of the same payer apart, and then the card says to send the cents too; the instructions, never the document, stay in sessionStorage per charge, and the page reads
  the charge every 5 s: `processing` once the transfer arrived (never expired, not cancellable),
  then `paid`. **The other way inside the page** (product owner, 2026-11-13: the payer never sees
  the marketplace's window, quotes or "buy" flow): when the charge's read says `p2pDirect: true`, the
  `p2p` choice (labelled a transfer to a verified person, never crypto, a token or "buy") runs in
  `src/scripts/payments/fiat-direct.ts` over the keyless `/v1/payment-links/fiat/{id}/direct/*`
  routes (`src/lib/payments/p2p-direct.ts`, its trust boundary, tested in `p2pDirect.test.ts`):
  email, its 8-character code, city and phone, the texted 4-digit code, the ID check in its own tab
  (an https link only; read every 5 s while shown, "I'm done" reads it at once), review or rejected,
  then the account the payer pays from (a saved one, or holder, CVU/CBU with both check digits,
  CUIT/CUIL with its check digit, bank and account type, in their own name), the order: `matching`
  (read every 4 s), `pay` (the verified person's account and alias to copy, the exact amount, a clock
  to `dueAt`, "I transferred" behind a confirmation dialog), `confirming`, then `completed` (the paid
  view), `cancelled` (start again) or `disputed` (support, with the reference). The server's opaque
  session travels in `X-Payer-Session` and is the only thing kept, with the order's id, in
  sessionStorage per charge (`fiatStorageKey`); a 401 goes back to the email and resumes the order
  after; paid or closed forgets it. An order on its way is followed past the charge's deadline and
  through `processing`. With `p2pDirect` false the window stays. The bank-transfer provider is never named either; its webhook,
  `POST /v1/onramp/transfer/webhooks`, has its own keyless gateway route (`<route>-transfer-webhooks`,
  POST only, no CORS, like `-p2p-webhooks`).
- **Never framable**: the middleware adds `X-Frame-Options: DENY` and `frame-ancestors 'none'`
  to every payments response.
- **Only the page's own scripts run on the payments domain** (`src/lib/payments/csp.ts`, security
  audit 2026-11-11: an injected script could change the address a payer sees). Every HTML page gets
  `script-src 'self'`, the SHA-256 of each inline script in the HTML it sends, and a per-response
  nonce that only Cloudflare's injected detection script uses, plus `script-src-attr 'none'`. So:
  no inline `on*=` handler, no `javascript:` URL, no script from another origin, no `eval`, and a
  new inline script is fine (it is hashed as sent). Never `set:html` anything a visitor or the API
  controls into these pages: a script injected on the server would be hashed with the rest. The
  private checkout (`/zk/…`) gets the script policy as Report-Only (bb.js needs
  `'wasm-unsafe-eval'` and a blob: worker) until a testnet payment runs clean under it; then flip
  `ZK_SCRIPT_POLICY_ENFORCED`. A new third-party script on these pages means a new source in the
  policy, on purpose, in the same change. Payment pages (checkout, `/pay`, previews) are `noindex` (the
  home and the content pages are the indexed ones), and the domain has its own seven-language
  catalog (`src/lib/payments/i18n.ts`, parity checked by `tests/unit/paymentsI18n.test.ts`).
  An indexable page's language is its address (English bare, `?lang=` otherwise); a payment
  page resolves it as ?lang → cookie → Accept-Language → en (see "one address per language").

### One nav on every view

- **The general nav (`src/components/cosmos/layout/Nav.tsx`) is on every page of the three
  domains.** `CosmosLayout` renders it through the `SiteNav` island unless the page's own React
  tree does (`nav={false}`: Landing, Pricing, Dashboard). `PaymentsLayout` always renders it,
  reading who is signed in from `/api/nav-session` like the company site does, and
  reloading on a language change, because payments copy is server-rendered.
- Its styles, burger and mobile menu included, live in `cosmos.css`, so any page that loads it
  draws the bar the same way. **At the very top of a page the bar has no surface** (no fill,
  border or blur: `.nav:not(.scrolled):not(.menu-open)`); it takes one back once the page moves
  or the mobile menu opens. **That never waits for React** (product owner, 2026-11-03: the bar
  "stops covering and blurring the background"): an inline head script in both layouts
  (`src/lib/nav-scroll.ts`, tested in `tests/unit/navScroll.test.ts`) keeps `data-scrolled` and
  `data-past-panel` on `<html>` from the first paint, and the nav's styles read them beside React's
  `scrolled`, `over-ink` and `over-paper` (through `:where()`, so no selector gained weight).
  Before that, an island slow to hydrate, or one that never did, left the bar transparent while
  the page scrolled under it, and past a black hero white ink over white sections.
- **It works by keyboard, screen reader and touch.** Each mega trigger is a disclosure
  (`aria-expanded` / `aria-controls`); every panel and the mobile menu are in the page from the
  first render, hidden until opened, so their links are crawlable and Tab goes from a trigger
  into its links. Escape closes and returns focus, tabbing out closes, the burger names its
  state, and while the mobile menu is open the rest of the page is `inert` and does not scroll
  (`html.nav-locked`), focus moves into it and a desktop-wide window closes it. The language
  picker is a list of buttons (each in its own `lang`, the current one `aria-current`), the theme
  toggle is `aria-pressed`, and its labels are in the catalogs (`nav.main`, `closeMenu`, `theme`,
  `language`). Column names label link lists, they are not headings; the footer's group titles
  are h2.
- **The bar answers the pointer as the buttons do:** theme, docs, language and burger take the
  snap's ink in the outline colour (`--out-ink`, placed by `ink.ts`), the text items and sign-in
  sweep an underline. Floating panels (mega, mobile menu, menus, modals, toasts) reset to
  cosmos.css's tokens, except in the institutional skin (the payments site and the dashboard),
  where they take the skin's (`body.inst :is(...)` in institutional.css): a modal's or the mobile
  menu's button is the page's black, never the old navy. Modals are portaled to `<body>`, so they
  read the body's tokens.
- **Every page also has the footer's social profiles and a back-to-top button.** The profiles
  (X, Instagram, Discord, WhatsApp, LinkedIn) are `SOCIAL` in
  `src/components/cosmos/lib/constants.ts`, drawn by `Social.tsx` with Simple Icons' official
  glyphs (CC0). `BackToTop.astro` (both layouts) appears once the page has moved down a
  screen; it keeps its own label per language because the layouts read two catalogs.
- **A mega panel hangs from its own trigger** (product owner: it opened "from the middle"): sized
  to its content, pulled back inside the window when it would cross the edge, and growing out of
  the trigger (Nav.tsx sets the transform origin); it closes with a short exit.
- **No ghost links.** A menu or footer link renders only when it leads somewhere. The targets are
  listed by catalog position in `NAV_LINKS` / `FEATURED_HREFS` (Nav.tsx) and `FOOT_GROUPS`
  (Footer.tsx); a label whose page does not exist yet stays there commented out. Never ship
  `href="#"`; comment the link out instead.
- **On the payments gateway its own links stay on it.** `Nav` and `Footer` take `area`
  (`PaymentsLayout` and the landing pass `"payments"`): the logo goes to `/`, Pricing to the
  landing's `/#pricing`, and any link into `PAYMENTS` becomes a same-origin path
  (`localHref` / `homeFor` / `pricingFor` in `src/components/cosmos/lib/constants.ts`). Docs and
  sign-in still lead to the platform, where they live. The payments error page's button goes
  to `/` too: a payments page never sends the payer to the company site.

### The company home (cosmospay.lat)

- `src/pages/site/index.astro` renders `components/cosmos/Landing.tsx`: the wallet panel first
  (it holds the page's only h1, what Cosmos Pay is, with the brand's line as its tag), the
  developers' hero (an h2), then DevKit, Api, Integration, Solutions, Stats (with "What is Cosmos
  Pay?"), Stories, Resources, Marketplace and the final call. Its title and description are
  `landing.meta` in the visitor's language.
- **Only checkable claims, as on the gateway** (product owner, 2026-10-31): every figure is a
  product fact computed in `marketing/data.ts` (the chains a payment settles on, `NETWORK_IDS`
  for swaps, Starter's rate from `plans.ts`, the checkout designs and languages), never a volume,
  an uptime, a request count or a customer. Stories are use cases with no company names or
  figures; there is no testimonials section until there are real customers to quote; Resources
  link only to docs pages that exist. What the product lacks (GraphQL, a CLI, "Elements",
  invoicing, custodial wallets, card or bank payments, disputes, uptime SLAs, SSO) is not
  advertised anywhere, the nav and `/pricing` included.
- **Headings read as text:** a section number (/01, /02...) is `data-num` on the heading, drawn
  by `[data-num]::after` in cosmos.css, never a span inside it; a title on two lines is one text
  node with a newline (`white-space: pre-line`), never a bare `<br>`, so extracted text keeps its
  spaces.

### The company About page (cosmospay.lat/about)

- `src/pages/site/about.astro`, server-rendered from the platform catalogs' `about` block (seven
  languages) on the company skin (`lp-panel` panels alternating black and white, `/0n` headings,
  the navy closing panel), registered like /pricing: `site-meta.ts` (titles, descriptions,
  `PAGE_LANGS`, crumbs), the sitemap with hreflang, `SITE_PATHS` in `hosts.ts`, the footer's
  Company group (`ABOUT` in constants.ts, so on all three domains) and both llms.txt files. The
  company nav has no About or Company slot, so it carries no link. Its JSON-LD is an `AboutPage`
  (`CosmosLayout pageType`) whose `mainEntity` is the shared Organization (`#organization`),
  plus the BreadcrumbList. The nav starts transparent over its black hero (`navOverPanel`) and a
  language picked there reloads the page (`reloadOnLang`), since its text is not an island.
- **Only facts with a public source** (product owner, 2026-11-01): what Cosmos Pay makes and on
  which networks (the products' own pages), Argentina (the GitHub organization's location and its
  profile, "Built in Argentina"), the public repositories of github.com/CosmosPay and the SDK on
  npm (Apache-2.0), the contact address and the footer's profiles (`SOCIAL`), and what the code
  proves (no private keys stored, the rates of `plans.ts` on /pricing and compared on the
  gateway's /compare, the public docs and OpenAPI document). No legal name, tax id, street
  address, founders, team size, dates, customers or funding until the owner provides them; the
  Organization's JSON-LD `address` is the country only (`addressCountry: AR`, product owner,
  2026-11-01). The page's header comment names each fact's source; a new fact brings its source with it. Under the
  lede one visible line (`about.disambiguation`) says Cosmos Pay is a different project from the
  Cosmos Network (ATOM), in the words of the Organization's `disambiguatingDescription` and
  llms.txt.

### The company Brand page (cosmospay.lat/brand)

- `src/pages/site/brand.astro`: what press, partners, integrators and directories need to name and show
  Cosmos Pay, server-rendered from the platform catalogs' `brand` block (seven languages) on the
  company skin, panels alternating black and white, `/0n` headings, the navy closing panel. Registered
  everywhere /about is: `site-meta.ts` (titles, descriptions, `PAGE_LANGS`, crumbs), `lang-urls.ts`,
  `indexable.ts` (so the sitemap with hreflang, llms-full.txt, the share cards and analytics), `SITE_PATHS`
  in `hosts.ts`, the footer's Company group (`BRAND` in constants.ts, all three domains), both llms.txt,
  its Markdown (`brand` in `site-markdown.ts`) and `page-dates.ts`. Its JSON-LD is a WebPage `about` the
  shared Organization (`CosmosLayout about`) with its BreadcrumbList.
- **What it shows is `src/lib/site/brand.ts`** (pure; the page, its Markdown and the kit read it): how the
  name is written ("Cosmos Pay", the products Cosmos Pay Payments and Cosmos Pay Wallet, "CosmosPay" only
  as the GitHub and X handle). **Never the About page's `about.disambiguation` line** (product owner,
  2026-11-24): press and directories copy from this page, and that line never appears in commercial copy;
  `seoMarkdown.test.ts` fails on it (or on "Cosmos Network") in the page's Markdown in any language. The
  logos (the Cosmos Pay lockup in black, white and the agency's all Cosmic Blue, the wallet's lockup, the
  isotype, the app icon and the one-colour app icon, each SVG and PNG), clear space (the height of the
  wordmark's c, measured on the file and checked by the test), the isotype's 24 px minimum and five
  things not to do, drawn; the four colours (the `--cosmos-*` tokens of cosmos.css, which the test
  reads), each value a copy button; Open Sauce One as its own files state it (designer, SIL OFL 1.1, the
  project's repository: the test reads the WOFF2 name tables) with its desktop files (below); the
  astronaut's seven poses in their three drawings (black line, Cosmic Blue line, sticker for dark grounds)
  and BRAND.md's rules for it, then the phone pose's four vector drawings (`personaje/celular-1..4.svg`);
  the ribbon and the six strokes; a usage line (to refer to Cosmos Pay, not a partnership or an
  endorsement) and the contact address. The rules are BRAND.md's (sections 3, 5 and 6); the blue lockup,
  the one-colour icon and the phone drawings have none there, so the page gives them none.
  - **The blue lockup**: its PNG is the agency's `lockup-cosmos-pay.png`; its SVG is the lockup's
    `currentColor` file written in `#000877`. The test draws the SVG over the PNG (one colour, the same
    proportions, alpha within anti-aliasing at the best quarter-pixel offset).
  - **The one-colour app icon is `isotipo-variante-1-mono.svg`**, the square with the C cut out (one path,
    `fill-rule="evenodd"`). The agency's `-mono` icons filled the C and the square in one colour, so the C
    vanished; all three were redrawn that way, and the test renders each against the two-colour icons.
  - **The typeface's desktop files** are `public/brand/fonts/OpenSauceOne-{Light,Regular,Medium,SemiBold,Bold}.ttf`
    and `OFL.txt`: the project's `fonts/ttf` and "Open Sauce One OFL.txt" at commit `TYPEFACE.commit`
    (github.com/marcologous/Open-Sauce-Fonts), unchanged. The test checks each file's git blob id against
    that commit, their name tables, and that their metrics and kerning tables are the WOFF2 files'. A
    font update moves the files, the commit and the blob ids together.
  **Left out on purpose**, each named in the file's header: the "cosmos" wordmark alone, the duplicate
  app icons (`isotipo-variante-3*`, `isotipo-variante-2-mono`), `planeta.png`, and the Aeronaut-based
  display face (a trial licence: never shipped or named).
- **The kit holds exactly what the page offers.** `npm run brand:build` (`scripts/build-brand-kit.mjs`
  over `src/lib/site/brand-kit.ts`) makes, from the committed files, the SVGs of the logos drawn in
  `currentColor` in each ink they have no file in (black, the lockup's blue, the one-colour icon's
  white), every logo's PNG but the agency's blue one and the phone drawings' PNGs (resvg, pinned,
  transparent), the palette text and the ZIP
  (`src/lib/zip.ts`: Node's zlib, no dependency, one fixed timestamp, so the same files make the same
  bytes) into `public/brand/kit/` (git-ignored), and the kit's size into `src/assets/brand-kit.json`
  (git-ignored) for the download button. It runs in build, build:app, predev and dev:mock, so nothing
  there is older than the drawings. `tests/unit/brandKit.test.ts` builds the kit and reads it back (its
  entries are `brandDownloads()` and the README, each byte as committed or made); `npm run test:smoke`
  fetches every download link of the built page (200 and its type) and compares the served ZIP's entries
  with them.
- **`/brand` shares its name with the static folder `public/brand/`.** The Node adapter serves files
  first, but a directory with no `index.html` is handed on (`trailingSlash` is "ignore"), so `/brand`
  reaches the middleware and renders, `/brand/` is the page's slash form (a 301 to `/brand`), and every
  file under `/brand/` still answers on all three domains. Never put an `index.html` in `public/brand/`,
  and keep the payments robots.txt's `Allow: /brand/`; the smoke test checks all of it on the build.
  **In `astro dev` on a case-insensitive disk (Windows, macOS) `/brand.md` is this repository's
  `BRAND.md`**: Vite serves files from the project root before the app sees the request (a browser
  then gets a 404). Production serves only `public/`, so there `/brand.md` is the page's Markdown;
  read it on a build (`npm run build:app`, then `npm start`), as the smoke test does.

### The institutional skin (payments site and dashboard)

- `src/styles/institutional.css`, switched on by `class="inst"` on `<body>` (`PaymentsLayout`
  always; `CosmosLayout bodyClass="inst"` for the dashboard), re-declares cosmos.css's tokens:
  a light neutral canvas and white cards. **The palette has ranks, set by the product owner:
  black is primary** (buttons, links, figures, the account card: `--btn-bg`, `--accent`,
  `--navy`, all `#13131A`, inverted to white in dark mode), **neutral greys are secondary**
  (canvas, surfaces, lines, tints; no blue cast), and **the corporate blue is tertiary**
  (`--tertiary`: the light buttons' hover ink, the dashboard chart, focus rings). Don't bring blue back
  as a primary colour. It follows the product owner's reference shots; BRAND.md is the
  direction (logo, Open Sauce One), not a hard limit. The checkout designs follow it too:
  Receipt's page is a neutral grey, Card's is black.
- Filled surfaces use `--btn-bg` / `--btn-fg`: in dark mode `--accent` is white, meant
  for text and icons.
- **Solid colours only:** no gradients (backgrounds, glows, thumbnails), no dark bands in light
  mode (every section follows the theme), and no decorative chips (status and network are
  coloured text). The product owner rejected all three as generic.
- **Cosmos Lazos (`--ff-display`) is for the logo and very specific highlights only**; no page
  sets it today. Titles, numbers and brand names are Open Sauce One (weight 600, tight
  tracking). Don't spread it to section titles.
- **Buttons are the Stellar Snap's** (`.btn` in cosmos.css): pills with a 1.5px outline and an
  ink fill that grows from where the pointer enters, placed by `src/scripts/ink.ts` (both layouts
  load it). A variant names its ink with `--ink-fill` / `--ink-fg`. **The ink goes by the
  button's own colour** (product owner): a black button paints white (`--btn-ink`, keeping its
  black outline), a white or outlined light one paints the corporate blue (`--out-ink`, its
  outline turning blue with it). Dark mode swaps them, since there the filled button is white.
- **The dashboard follows the product owner's gateway-dashboard reference strictly** (Dribbble
  "Gateway dashboard", 2026-10-25), on `src/styles/dashboard.css`:
  - **The shell fills the window, with no frame or border around it** (product owner: the
    reference shot's rounded frame was its presentation, not the product): the sidebar on the left (`widgets/Sidebar.tsx`: logo, "Main menu" and "Preferences" split by a hairline, plain
    links whose current one is bold, groups that open into a dashed tree with a dot on the current
    view; a group with one visible view renders as a plain link), the general nav inside the
    content column (`Nav inDash` gives `.nav-dash`: no logo, no surface at the top but its bottom
    line always drawn, product owner; the logo comes back on screens where the sidebar is
    off-canvas), then the page head: the view's name as the h1,
    a slash and the organization as a breadcrumb menu (`OrgSwitcher variant="crumb"`), the three at
    one size (`--title-fs`, 24px: its letters as tall as the environment switch's selected pill;
    product owner: never an arrow, never two sizes, in proportion to the switch), Sandbox / Production
    and the outlined "create organization" (icon only on phones). On a phone a long head gives way
    instead of scrolling the page sideways: the organization's name first (down to its first letters
    and the chevron), then the view's name ends in an ellipsis. The environment survives a reload:
    the switch writes the `cosmospay-env` cookie and `dashboard.astro` reads it, so the first render
    is already on it. A view's own h2 stays
    for assistive tech only and no view has a visible subtitle. The sidebar entries are `SIDE` in
    `dashboard/data.ts`; a group slides open and closed (its height animates; closed, it is inert).
    The sidebar's logo never moves (product owner): on a window too short for the menu only
    `.side-nav` scrolls, under it.
    `DISABLED_VIEWS` there switches a view off (out of the sidebar and the search, its link opens
    the overview): Fiat, temporarily (product owner, 2026-10-25), the organizations' (`blindpay`)
    and the platform admin's (`adminFiat`, whose API answers 404 while the BlindPay plugin is off;
    `FIAT_ON` in `AdminViews.tsx` drops the overview's fiat panel and the organizations' fiat
    columns with it).
  - **The bar carries the dashboard's search** (`widgets/DashSearch.tsx`, passed to `Nav` as
    `search`; Ctrl K / Cmd K or "/" focus it): a combobox that finds the pages by name (and by
    their group's) and, with a query, searches payments, swaps and liquidity by writing their `q`
    filter to the URL; `FILTERS_EVENT` (`dashboard/hooks.ts`) makes a list already on screen read
    it again. On phones it shrinks to its glyph and opens over the bar.
  - **The overview** (`views/OverviewView.tsx`): a black account card (its up and down arrows step
    through the organizations and are not drawn when there is no other one, product owner; name,
    plan, the plan's standing in its colour (green active, yellow paused or a payment overdue, red
    suspended; product owner), created date, the settled volume in USD, the plan's rate
    and the environment as text split by a hairline) beside a white panel like every other one
    (product owner: no grey panel): "Quick links" as four rectangular tiles (an icon in a small
    square and the view's name; product owner: in place of the balances, which keep their own view),
    the organization ID to copy, "Create payment link" and "Swap". **The quick links follow each
    person's use** (`src/lib/dashboard-usage.ts`, tested): Documentation, API keys, Webhooks and API
    logs until a view earns a place with recent use (every view opened counts, halving every two
    weeks; only views the viewer may open), kept per account in the browser
    (`cosmospay-usage:<user>`, the shell records each view it shows). Money and counts **count up
    digit by digit** (`components/Odometer.tsx`, the payments landing's effect: the card's volume,
    the activity's figures) whenever they arrive or change. "Activity" with Daily / Weekly /
    Monthly / Yearly over a row of five figures that are tabs (WAI-ARIA, arrow keys), each over its
    own chart (product owner: the summary must show
    swaps, liquidity, webhooks and their own charts, not payments only). **A chart tells
    something** (product owner, 2026-10-27): `components/StackChart.tsx` splits every count by how
    it ended (completed at the baseline, pending, not completed; webhooks delivered and failed;
    private payments expired), the legend gives each part's window total and share, and the
    tooltip a bucket's total, each part with its share, and what it settled in USD (payments,
    swaps, private payments). A volume is one USD series on its own axis (`currency`): never two
    scales on one plot. The outcome palette (`--viz-done/-wait/-fail`, its own steps in dark mode)
    was validated with the dataviz skill's script; the amber sits under 3:1 on white, so every part
    is also labelled in the legend, the tooltip and the hidden table. Bars are square (product
    owner), a 2px surface gap between stacked parts, solid hairline grid. **The chart's form is
    the viewer's choice** (product owner, 2026-11-04, "con un iconito"): three icon buttons beside
    the period pick stacked bars, lines (one 2px line per part on the same axis, an end-dot on the
    latest bucket) or stacked areas (a light wash per band under its line), one choice for every
    activity chart kept in the browser (`useChartKind` in `ActivityPanel.tsx`, `cosmospay-chart`).
    Every form keeps the same axis rules, tooltip and hidden table; lines and areas answer the
    pointer with a crosshair and a dot per part, drawn in HTML over the stretched SVG so they stay
    round. On a phone the tooltip sits centred over the plot. Each figure carries an
    insight line, not a bare number (the completed or delivered share, the average ticket, what
    swaps settled, the fees), and its growth against the window before (tertiary blue up, red down) and its chart a link into its view, filtered to the
    window where the view has a date filter. Then "Transactions" with Today / Week / Month / Year,
    the shared filter bar (settled / in progress / failed, network, search) and one line per
    payment (status icon, label over value, a menu to copy the ID, open the explorer on its chain
    or that payment in the Payments view), paged like every table (rows per page, empty rows keeping
    the height); "View all payments", at the pager's end, keeps the period, network, search and
    "settled". Counts never build a plural from a suffix: `countText` picks the singular string.
  - **Every list of money or events carries its own activity** (product owner, 2026-10-26):
    `components/ActivityPanel.tsx` is the overview's activity, shared (`ViewActivity` reads its own
    series): Payments shows settled volume (USD) and payments, private payments their settled volume
    (USD) and the payments created (the series' `zkPayments` part), Swaps, Liquidity and Webhooks
    their one figure (a single figure stands alone, not a tab). Each sits above its list; only the
    overview's charts link into a view. **Figures always come first, then the tables, in every view**
    (product owner, 2026-10-27): a second table goes after the main one, never above the figures. A list with no series of its own (customers, products,
    API keys, logs, client activity, users) opens with `ViewFigures` (same module): the activity
    panel's figure strip without its chart, its numbers counted from the list, a skeleton while it
    loads and a dash when it failed. **A second list on a page** (a webhook's
    deliveries, the most frequent errors, recent settlements, Settings' team and wallets) is a
    `hub-section` with its `h2`
    heading, then its own `FilterBar` (its own URL keys when the page's first list already uses
    `q`/`status`/`date`, e.g. `accq`) and its panel, as the overview's transactions; never a title
    inside the panel.
  - **The view-by-view review (product owner, 2026-10-27): every list is the Payments table.** Rows
    open their detail (a record view or a dialog that also offers the row's management actions;
    `components/RecordDetail.tsx` is that dialog: eyebrow, name, fields, actions); the
    first cell is the record's `RecordLink` (link, copy, hover preview); a created/added date column;
    the actions cell (`row-actions`) holds the details icon, the row's main action as an icon (edit,
    create the private account, continue a pending swap or deposit, redeliver, sell), the explorer
    (drawn disabled until there is a transaction) and delete, then the `RowMenu` with every action;
    `FillRows` with the load error said as such, `Pagination`, a `TableSkeleton` with the table's
    columns. **Every delete (and a secret rotation, an invitation's revoke) asks first**
    (`ui/ConfirmModal.tsx`), from the row, its menu and its detail alike. A view the account may not
    open lands on the overview, its address and title too (Dashboard.tsx). Settings opens with its
    figures (members and seats, pending invitations, wallets, API keys), then the organization's
    details and plan, then the team (members and pending invitations in one table, a status filter;
    the owner's edit and remove drawn disabled) and the wallets (`OrgWalletsSection`).
  - **A form with many fields or much to read goes in steps** (product owner, 2026-10-27):
    `components/FormSteps.tsx` (`useFormSteps`, `FormSteps`, `FormStep`, `FormStepsFooter`): the
    steps named at the top, the current one in ink and a passed one with a check (a button back to
    it), "step n of total", the first field focused on each step, "Next" only once the step is valid
    and the form's own action on the last. In steps: the payment link (amount, destination, fee,
    design), the private payment (amount and customer, details, fee), the API key (details,
    permissions), the member invitation (a dialog: email and role, permissions), the liquidity
    deposit (pair, amounts), the Stellar wallet (address, signature) and BlindPay's (off while Fiat
    is): the KYC receiver (who it is, then what its type and level ask for: personal data, documents,
    source of funds; or the company, its documents, its owners), the payin (quote, confirm) and the
    payout (quote, then the sending wallet and its signature), the receiver's bank account (a dialog
    over its detail: the account, then its numbers; its wallet is a dialog too); "Get quote" moves on
    by itself and a changed field drops the quote. Every "add"/"create" is a dialog, never an inline form: the swap
    form ("New swap" in Swaps' filter row; the overview's "Swap" opens it with `?create=1`) and the
    support ticket too. Support (the customer's and the staff inbox) is the Payments table too:
    figures per status, the tickets as rows (subject with its unread count, priority, status, last
    message, updated; the inbox adds the customer and moves a ticket's status from the row's menu),
    and a row opens its conversation in a dialog (`components/TicketDialog.tsx`: the thread, the
    composer and, for staff, the customer, when they were last seen and the status and priority
    pickers). The webhook form checks its URL is one before sending and words the server's refusal
    of a non-public host (and any other failure) in the user's language. The Payments API answers
    its lists as a page (`{ data, total, take, skip }`): `cosmosWebhooks.list` returns the page's rows
    (`lib/upstream-page.ts` `pageRows`), as `/api/webhooks` documents (reading the page as the list
    left the webhooks table empty). The webhook log says a delivery's outcome as ok / fail / pending;
    `LogsView` reads them as the deliveries' SUCCEEDED / FAILED / PENDING. Dialogs stack (`ui/Modal.tsx` keeps the open ones): only the top one answers
    Escape and keeps Tab, so a token picker or a confirmation closes alone over its form or detail;
    a dropdown inside one (`Select`, `CountrySelect`, `MiniSelect`) closes alone on Escape too.
    The invitation says before sending what the server would refuse: an email already in the team or
    invited (under the field), every seat taken (members plus pending invitations; "Invite member"
    disabled, with why); a refusal still reads in the user's language, never the server's English.
  - **The activity comes from `GET /api/cosmos/series?period=day|week|month|year`**, the community
    server's `GET /v1/summary/series` (30 days, 12 weeks, 12 months, 5 years, UTC buckets, weeks
    from Monday), with the window's totals (distinct payers too) and the window before it, plus
    `swaps` (Stellar DEX, Solana / Monad, cross-chain and USDT0), `liquidity`, `webhooks` and
    `zkPayments` (private payments: created, settled, expired, volume and fees) for the same window, each with its own buckets (consumer and network; cross-chain and USDT0 count zero
    in the sandbox). **A chart with nothing to draw shows its window at zero** (product owner: fill
    with 0): no buckets, or a part a server does not send, draws the window's buckets (`zeroBuckets`,
    as the server cuts them) empty. **The settled volume is in USD** (product owner): the server
    prices each settled asset from NEAR Intents' token list (`volumeUsd` on `/v1/summary` and on the
    series' buckets, totals and previous window; testnet assets at their mainnet counterpart's
    price), and says how many settled payments it could not price (`unpriced`, shown under the
    figure). Raw `volume` (every asset's amount added) is no longer shown anywhere. A window that
    fails to load, or a volume the server could not price at all (`volumeUsd` null), shows a dash.
    The list reads `GET /api/payment-intents?createdFrom=…`.
  - **No ghost controls; everything named on screen opens** (product owner, 2026-10-25). A button
    or link that does nothing, an always-disabled one or a figure that names something with no way
    to it is a bug. What exists:
    - `goFiltered(go, view, params)` (`dashboard/hooks.ts`) opens a view already filtered: its
      `useListFilters` keys (`q`, `status`, `chain`, `date`...) or a one-off request read by
      `useUrlRequest(key)` and dropped from the URL: `open=<id>` shows that record (Swaps,
      Liquidity, private payments, Support's tickets; read by id when the list does not hold it;
      Payments sends it to the payment's own view), `create=1` opens Payments' form (with `amount`,
      `asset` and `note` from a product).
    - **A payment opens on a view of its own, never a dialog** (product owner, 2026-10-26):
      `views/PaymentRecordView.tsx` at `/dashboard?view=payment&id=<id>` (`RECORD_VIEWS` in
      `dashboard/data.ts` names each record view and its list; the sidebar marks the list). Every
      way in calls `openRecord("payment", id)` (`dashboard/hooks.ts`, an event the shell hears):
      the overview's transaction rows (the whole row), Payments' and Balances' rows, ids and menus,
      a customer's payments, a link just created; `recordHref` is its address for links and new
      tabs. The page reads the record by id on the server's `?id` and follows it while it is not
      final. **Its head is its route** (product owner: never "Payment / organization"): a back
      button, the list's name as a link, a slash and the record's short id as the h1 (the id gives
      way on a narrow screen). The back button returns to the entry before (`history.back()`) when
      the dashboard made the current one, else opens the list. **Only a pending payment can still
      be paid**: once submitted, paid, failed or expired the view is history (product owner: an
      expired link offers nothing to keep paying): no QR, checkout link, wallet link, XDR or
      design, and its menus disable "copy link" and "open checkout" with the reason. The design
      options there are compact (`CheckoutDesignPicker compact`: small, one row, no descriptions).
    - **Every move between views is a history entry** (product owner: the mouse's Back went to the
      landing): `navigate` in `Dashboard.tsx` pushes the view's address (state `{ dash: true }`)
      for the sidebar, the search, `goFiltered`, `goToAdmin` and `openRecord` alike, before the new
      view writes its filters, so each entry keeps its own; `popstate` restores the view and record
      the address names and re-reads the filters (`FILTERS_EVENT`). A move to the view on screen
      adds nothing.
    - The Balances view's tiles open their settled payments, notifications open the record their
      metadata names (`targetOf` in `NotificationsView.tsx`), a customer's payments open in Payments (searched by
      the wallet that paid, `p.source`), products and webhook endpoints open their edit forms, a
      delivery its detail (the error, the attempts) with a failed-only filter, a private payment
      its detail, the admin overview's figures their lists (`goToAdmin`, a venue or fiat tab).
    - **Every reference copies, and previews whatever it can** (product owner, 2026-10-26): ids,
      accounts, endpoints, keys, pools, paths are a `components/RecordLink.tsx`: it opens (a link to
      `?view=…&open=<id>`, a plain click in place, a modified one a new tab; a button for a record
      with no address, as an endpoint; an external link for an explorer), its copy button copies
      the full value (`CopyRef`), and a card previews it on hover or focus
      (`components/RecordPreview.tsx`: `PaymentPreview`, the generic `PreviewCard`; portaled and
      fixed, so no table scroller clips it, hoverable, Escape closes it, no native title stacked on
      it). Accounts are `components/AddressLink.tsx` (explorer, copy, a card with the full address,
      the network and what the screen knows: the organization wallet it is, the payments listed
      with it). Cells show ids shortened (`shortAddress`); the card, the copy and the link carry
      the full value. Where: the overview's transactions (payment, paid by, paid to), Payments,
      Balances, Swaps, Liquidity (operations, pools, positions), private payments, Customers (the
      customer, its account, its payments), Products, API keys, webhook endpoints and deliveries,
      API logs (the path) and notifications (the address, copy only). The admin lists are the
      Payments table too (`AdminViews.tsx`: `statusFigures` their figures, `IdTd` the record's
      `RecordLink`, `AdminRowMenu` the actions cell, `AdminDetail` the row's `RecordDetail`, statuses
      in the reader's language; Fiat's KYC and transfer statuses as the organization's Fiat words
      them). Users opens its account's detail (role, plan and plan status changed there or in the
      row) and notifications open theirs (figures first: all, this week, sign-ins, changes; "Open"
      still goes straight to what one names). Card classes are `rpv-*` (`.rp` and `.wrap` are
      taken elsewhere).
    - A pending Stellar payment's detail checks a transaction hash (`/validate`) for a payer whose
      wallet never reported back.
    - An empty list stays empty (product owner, 2026-10-26, repeated 2026-10-27: no "nothing
      here" text or create button anywhere, tables, detail lists, menus and form fields included;
      the view's first action is in its filter row); a list that failed to load still says so in
      its middle row. A plan limit (API keys,
      production keys, organizations, a locked organization) opens the plan dialog for whoever can
      change plan (keys: only the organization's owner, whose plan sets them) and says who decides
      otherwise. A control the viewer may not use (a permission) is hidden, not disabled; an
      action that does not apply to one row (no transaction yet, a completed payment) is drawn
      disabled, saying why, so every row's buttons line up (product owner, 2026-10-26).
    - **Every row leads with an icon and ends with its "⋮"** (product owner, 2026-10-26): the
      token it handles with its network's badge (`TokenMark`: payments, balances, swaps,
      liquidity, private payments), a status mark (`components/StatusIcon.tsx`: deliveries, the
      overview's transactions) or the kind of record (`am-sq`: products, keys, endpoints;
      avatars for customers). `components/RowMenu.tsx` is the row's menu (details, a new tab, copy
      the id or the link, the explorer, the row's own actions; portaled and fixed, focus moves
      into it, Escape returns it; an action that does not apply stays disabled with its hint).
    - **Filters show their options' icons**: a status's mark (`StatusIcon`, `paymentTone`,
      `pillTone`) and a network's logo (`NetworkMark`), in the list and on the chosen value. So do
      the cells: a status (`Pill`) is its mark and its coloured word, never a dot (done is green in
      both themes, never the ink), and a network cell carries the network's logo (both for a swap
      between networks).
    - The account menu's item opens the personal account view in place (`Nav onAccount`); the
      notifications view is titled as the sidebar names it.
  - **One filter row for every list** (`components/FilterBar.tsx`, the logic pure and tested in
    `src/lib/dashboard-filters.ts`): the search, then a dropdown per filter (status, network, type,
    date), each showing its name until it is set and filled ink while it filters, with how many rows
    each option would show (each control counts what the others leave); "clear filters" once any is on
    (the count of rows shown is for assistive tech only: the pager shows the range), and **the view's
    own buttons at the row's right end** (`FilterBar actions`;
    product owner: create payment, add product, new ticket... sit at the filters' height, never on a
    row of their own above the list). A view whose sections are tabs (Liquidity) puts them at the
    end of each tab's filter row (a lookup, as the pools' assets or the positions' account, is that
    row: `.fbar.liq-lookup`), never beside the tabs. Products, Customers, Webhooks, API keys and Support have a
    filter row too. **Status is never a separate row of tabs** (product owner): the
    admin lists and the support inbox (`FilterBar`: search by subject, customer or message, status
    with counts) put theirs in the same row
    as their search. The filters live in
    the URL (`useListFilters`, read after mount so the server render matches), so a filtered list
    survives a reload and can be shared; switching views drops them. Tabs remain only for sections
    (Liquidity, Fiat) and periods (the overview), as segments, never chips.
  - **Data loads in one go, never request after request** (product owner, 2026-10-26):
    - `dashboard.astro` reads what the first render needs together (organizations, profile, role:
      one `Promise.all`) and hands the shell the organizations, the active one (the
      `cosmospay-org` cookie the shell writes) and the view the address names (`?view=`). So the
      first render is the right view of the right organization: no request waits for the
      organizations, and no overview mounts and fetches only to be replaced. A failed read of the
      organizations is not "no organizations": the onboarding gate is skipped and the shell reads
      them itself (it used to send someone with organizations to create a first one).
    - The shell's own data (notifications, invitations, support's unread count) and the overview's
      first look (summary, series, transactions) each go out as one `Promise.allSettled` (one that
      fails never holds back the others); a period changed afterwards fetches only its part.
      Views that read several lists already use `Promise.all`.
    - `usePolling` fires on mount unless given `{ immediate: false }`: a view that loads on its
      own passes it, or every mount asks twice at once.
    - Each request reads the session once: `src/lib/request-session.ts` (the middleware and every
      API route share the answer for the same request). Better Auth's cookie cache was tried and
      left off: it only refreshes through its own endpoint, so it saved nothing here while letting
      a revoked session work for its lifetime.
    - Measuring: `astro dev` is far slower than the build (Vite compiles modules while the page
      hydrates, and API routes queue behind it); time the dashboard on `npm run build` +
      `node --env-file=.env dist/server/entry.mjs`.
    - **The dev server does not watch generated folders** (`vite.server.watch.ignored` in
      `astro.config.mjs`: every `docs/` folder, so `public/docs` and the whole docs project, whose
      `src/` and `content/` `npm run build` rewrites; `docs-static`, `dist` and the Prisma client
      in `generated/`). In this OneDrive folder a
      watched folder that a build rewrites keeps firing change events (the watcher's reads make
      OneDrive touch the files again): on 2026-11-03 that held `astro dev` at two cores for hours
      and every page took 7 to 26 s. A new generated folder goes into that list; a dev server that
      idles above zero CPU is profiled before anything else.
    - **The dev server lets CORS preflights through to the middleware** (`vite.server.cors`
      `preflightContinue`, Vite's own localhost origins): Vite answered them itself without
      `Access-Control-Allow-Credentials`, so in `astro dev` the company site could not sign out on
      the platform while production could.
  - **Every table is paged and keeps its height** (product owner, 2026-10-26): `usePaged` (`hooks.ts`)
    pages at the viewer's rows per page (`PAGE_SIZES` 10 / 20 / 50, never more than 50; one choice
    for every table, kept in the browser as `cosmospay-rows`), `Pagination` under the table always
    shows the picker, the range and, past one page, the steps (as tall as the picker, its line and
    type: product owner). A chart whose legend names the currency ("Volume (USD)") shows plain
    figures on its axis and in its tooltip, never the currency again (product owner). A short or empty page is padded with
    empty rows (`components/FillRows.tsx`, each as tall as a real row of that table, measured); an
    empty list is just those rows, never an "empty" box. The actions column takes only the room
    its buttons need, against the table's right edge, so the width goes to the data (product owner:
    no empty band on the right). The table scroller is positioned, so a wide table's hidden labels never make the
    page scroll sideways on a phone. Small summary tables inside a view or a dialog are not paged.
  - **Every dropdown is `components/Select.tsx`** (no native `<select>` in the dashboard): the
    WAI-ARIA select-only combobox (arrow keys, Home / End, typeahead, Escape, a click outside), with
    marks and hints on its options, opening upwards when there is no room. It and every menu (the
    organization menu, a payment's menu, the toolbar `MiniSelect`, the swap settings, the nav's
    language and account menus, the country picker) pop open and closed: `usePresence`
    (`src/components/cosmos/hooks/`) keeps a popup while it plays its closing animation. Modals fade
    their backdrop in and out; closing one from inside (X, the backdrop, Escape) plays its exit
    before `onClose`, and Escape inside an open dropdown closes the dropdown only.
  - **Motion runs for everyone in the dashboard and the nav, reduced-motion settings included**
    (product owner, as on the payments landing; their own Windows has reduced motion on). Keep it
    short and small; do not add `prefers-reduced-motion` switches that turn it off.
  - **Fields are plain** (`.inst .field`): white, a 1px grey line, 12px corners, the label above and
    the help under the input (`Field` / `Sel` link it with aria-describedby), focus darkening the
    line with the tertiary ring. A text field never draws the square focus outline inside its rounded
    line (the product owner saw it as a stray box): `.inst :focus-visible`'s outline is off for text
    fields, which show focus themselves (their line and ring, or their well's `:focus-within`).
  - **One shape for everything** (product owner: "the same rounded pattern, no button outside that
    style"), tokens on `.inst` at the end of `dashboard.css`: every button, icon button, segment,
    toolbar search and filter is a pill; form fields and small boxes `--r-field` (12px); options in
    a list or menu `--r-item` (10px); popovers, menus and the wells inside a card `--r-pop` (16px);
    cards and panels `--r-card` (20px); modals `--r-modal` (24px). A new component takes one of
    these. Icon buttons and small outlined buttons take the snap's ink too (`ink.ts` lists them); an
    action in a panel's head is a small outlined button, a text action inside a table an underlined
    link.
  - **No chips**: plan, role, seat, lock, environment and ticket labels are coloured text.
  - **Copy says only what the screen needs** (product owner, 2026-10-25: no AI-style
    clarifications): no subtitles under view names, no note that restates a label, a placeholder,
    the network cards or the button (the swap button already names what is missing). A hint stays
    only when it prevents a mistake: a format, a requirement, a security warning.
  - **What loads has a standard skeleton** (`components/Skeleton.tsx`: `TableSkeleton`,
    `ListSkeleton`, `ChartSkeleton`, `Sk`): grey shapes of the content (rows, a status mark with
    label-over-value pairs, bars) with a light band sweeping across them, a solid blurred band rather
    than a gradient, each a polite status naming what loads. Content then arrives with a short rise
    (`.arrive`), table rows with their GSAP stagger, and the chart's bars grow from the axis.
  - Status is coloured text with a dot or an icon, never a capsule; section labels are plain
    sentence case; every overview block keeps `min-width: 0`, so nothing pushes the page wider on
    phones. To see it locally, sign in through local Authentik with the `.env` test account
    (`DEV_TEST_*`).

### Payment links on every network

- **A payment link settles on any network of `PAYMENT_NETWORK_IDS`** (36): the 35 of `NETWORK_IDS`
  (the swap platform's; the community server's `CROSS_CHAIN_NETWORK_IDS`) plus **Arc**, Circle's EVM
  chain, which no swap reaches and is not in `NETWORK_IDS`. Stellar, Solana, Monad and Arc are the
  chains with their own wallet links (SEP-7, Solana Pay, EIP-681 for Monad and Arc) and test networks
  (Solana devnet, Monad testnet and Arc Testnet in the sandbox); every other network is paid through a **deposit address made for each payment**, on
  mainnet and on the test networks the community server's sandbox settles (it lists the others,
  off, saying why), in one of the tokens the Payments API
  lists there, with or without an amount (product owner, 2026-11-16: the payer types it in the
  checkout), and with a merchant fee paid as the cross-chain route's own app fee to a route account
  (an organization wallet on NEAR, or an EVM one). The payer pays from any network and token, the
  commission on top; the merchant receives exactly the amount on the link's network. A mainnet
  Stellar, Solana or Monad link with no fee can be paid that way too, with or without an amount
  (`crossChainPayment` on the public read). Which deposit-network links can be paid is the server's
  call: `parsePaymentLink` accepts a test network, an open amount and a merchant fee there whenever
  the public read says `crossChainPayment` (it refused all three until 2026-11-17, so those links
  failed to load). The form is composed, not a stack of fields: the network
  as a `Select` of every network by name (none first for being ours), the amount with its asset
  dropdown in one well (as the swap widget; on the other networks the real cross-chain asset list,
  never sampled), the destination, and memo / message under "more options"; transaction intents
  (a known payer) are Stellar's only, Monad and Arc need an amount and take no wallet message, and a link
  that can be paid from another network has its own limits under "more options" (`depositLimits`). The schema (`src/schemas/payment-intents.ts`, tested) checks each network's
  address shape and decimals; the Payments API checks the rest.
- **The hosted checkout pays from another network** (`CrossChainStep.astro` in every design,
  `src/lib/payments/deposits.ts`, keyless `/v1/payment-links/{id}/deposit-assets`, `/quote`,
  `/deposits`, `/deposits/{depositId}`): network and token, the payer's refund address there, the
  quote, then the deposit address with its QR, wallet link where the network has one, memo and
  deadline, followed until paid (the open deposit's id is kept in sessionStorage so a reload shows
  the same address). Every answer goes through its parser: the deposit address must be one of its
  origin network, the wallet link one of the known standards, the QR a PNG, explorer links https. A
  route's refusal (a minimum, a token it cannot take now) is shown in the server's words, which name
  no provider. The token list comes with `routes`, the server's check of the main origins for the
  link's amount: a token the route cannot take for it is listed disabled, with the reason under the
  lists, before anyone picks it. On a link without an amount the payer types it first (`amount` on
  the quote and the deposit). Mock mode never fakes it: the token list is the real one, a quote or
  a deposit answers that mock mode cannot make one.
- **No way to pay before the payer's email** (product owner, 2026-11-16: a receipt always goes out).
  Every design's `EmailStep.astro` asks for it on an open link; until it is in, the page holds no
  QR, wallet link, manual transfer or deposit form (`emailGated` in `checkout.ts`, the QR's `src`
  and the links' `href` removed, not only hidden). The keyless `POST /v1/payment-links/{id}/payer`
  (`recordPayer`) records it as one checkout session and answers that session's `payerToken`, which
  the page keeps in memory and sessionStorage (per link: a reload neither asks again nor opens
  another session) and sends on its later calls: a changed email, the wallet events
  (`reportCheckoutEvent`) and every deposit (`createDeposit`). Every session keeps its own email, so
  another visitor never blocks the payer. The wallet events also carry what the session's wallet
  said it pays from (`address`: Freighter's account, sent when Freighter opens, before the payment
  exists) or the transaction it answered (`txHash`: the extension's): the receipt and the customer
  link go to the deposit's session, else the one session whose proof matches the settlement and
  was registered before the transaction closed on-chain; a bare `sent` decides nothing. A deposit refused as `payer_session_unknown` brings the email
  step back (a new session). The payment's view lists every email given (`payer-emails`). The embedded checkout
  (`<cosmos-pay-checkout>`) asks the same way before its QR; its strings are the hosted page's,
  word for word. A wallet link scanned outside these pages carries no email: nothing here can
  force one there.
- **`src/lib/chains.ts` is the network vocabulary** for every screen and route: names, native coins,
  test-network names (the four chains'), address shapes for all 36 (mirroring the server's rules),
  explorers (transactions and accounts, per network; mainnet only off the four) and the token
  presets. Presets are only addresses we verified: Solana USDC (mainnet `EPjF…Dt1v`, devnet
  Circle's `4zMM…ncDU`), Monad mainnet USDC (`0x7547…b603`, from NEAR Intents' list; Monad's test
  network has none) and Arc's USDC (`0x3600…0000`, the ERC-20 interface to its gas coin, one address
  on both networks) and EURC (`0xbEf5…21c1`, testnet `0x89B5…D72a`), all 6 decimals. Other tokens go
  by ticker and mint / contract (`TokenSelect`). `payment-link.ts` re-exports its chain list and
  explorer from there.
- **Arc is a native payment chain, never a swap or deposit network** (product owner, 2026-11-18,
  "implementala como se viene haciendo"). `CHAINS` has it beside Stellar, Solana and Monad;
  `DEX_CHAINS` (the swap screens, `SWAP_CHAINS`, the swap catalogue) does not, nor `NETWORK_IDS`,
  the deposit routes (`isSwapNetwork`, `takesDeposits`, `EVM_NETWORK_IDS`) or the public swap
  pages, and `parsePaymentLink` never takes `crossChainPayment` there. `EVM_CHAINS` (Monad, Arc)
  share the EIP-681 link, EIP-191 proofs and the deposit address per payment. Its gas coin is USDC
  (18 decimals), charged through the 6-decimal interface: `offersNativeCoin("arc")` is false, so
  no screen offers it beside the USDC preset, and the Payments API stores that interface for an
  Arc link with no asset, `USDC` or `native`. An EIP-681 link must carry its chain's id for the
  link's tier (`isWalletUri`: 5042 / 5042002 on Arc, 143 / 10143 on Monad), and
  `EVM_CHAIN_PARAMS` is what a wallet gets to add the chain (`wallet_addEthereumChain`). On a
  Monad or Arc link the hosted checkout shows a "Pay with <wallet>" button per EVM wallet the
  browser announces (EIP-6963, through the SDK's wallets module, loaded only there): it switches
  the wallet to the link's chain, adding it when unknown, sends what the EIP-681 link says and
  reports the account and hash as the session's proof.

### Customers and their wallets

- **A customer holds wallets on several networks** (product owner, 2026-10-27; the server's
  `customer_wallet`, unique per organization, network and address). `views/CustomersView.tsx`: the
  table shows each customer's network marks and how many wallets; the create form takes any number of
  wallets (network, address checked against that network as it is typed, name); the detail lists them
  with the payments each made (opening Payments searched by that wallet) and adds or removes one
  (`/api/customers/{id}/wallets`, `customers:edit`). A customer's payments are those any of its wallets
  paid. `account` is the server's deprecated first wallet: never read it in new code.

### Organization wallets

- **The organization's receiving wallets live in Settings** (product owner, 2026-10-25: asking people
  to connect a wallet from the payments views is impractical, and members without the permission
  must not be able to remove one or pick an address outside the list). Model `OrganizationWallet`
  (chain, address, optional name, what proved it); routes
  `/api/organizations/{id}/wallets` (list: any member; connect: `wallets:create`),
  `/api/organizations/{id}/wallets/challenge` (`wallets:create`) and
  `/api/organizations/{id}/wallets/{walletId}` (rename: `wallets:edit`; remove:
  `wallets:delete`). `wallets` is a permission resource like the others (owners and admins hold
  it implicitly). UI: `components/OrgWallets.tsx` (`OrgWalletsSection` in Settings,
  `ConnectWalletDialog`, `WalletSelect`, `useOrgWallets`).
- **Every wallet is proven by a signature over a server challenge** (2026-11-16). The member asks
  for a challenge (`POST .../wallets/challenge`: 32 random bytes, for that member, organization,
  network and address, valid ten minutes, at most 20 open per member and organization; model
  `WalletProofChallenge`, `src/lib/org-wallet-challenges.ts`), the wallet signs it, and the connect
  route checks the signature against the address, then uses the challenge up in one statement
  (`usedAt`, so a replay or a race finds it used) before it stores the wallet. The text signed is
  `walletProofMessage` (`src/lib/org-wallets.ts`: the organization, the network, the address, the
  nonce, issued and expires). Verification is server-side only (`verifyOwnershipProof` in
  `src/lib/org-wallets-verify.ts`, one verifier per scheme in `src/lib/wallet-proofs/`).
- **One scheme per network, the one its wallets implement** (`WALLET_PROVIDERS`; `provider` stores
  what proved the wallet, and "Proven with" shows it):

  | Network | Proof | Browser wallets (one click) | Pasted |
  | :--- | :--- | :--- | :--- |
  | Stellar | SEP-53, or the proof transaction signed as an XDR | Freighter | the signed XDR, any wallet |
  | Solana, Fogo | Ed25519 over the message | Phantom, Solflare | no |
  | Monad, Arc and every EVM network | EIP-191 `personal_sign`, signer recovered | any injected EVM wallet | no |
  | Tron | TIP-191 `signMessageV2` (`tip191`) | TronLink | the signature |
  | TON | TON Connect `ton_proof` over the nonce, for this host (`tonproof`): the state init must hash to the address and hold the key | any TON Connect JS bridge (Tonkeeper, MyTonWallet...) | no |
  | NEAR | NEP-413 with the nonce and this host as recipient, and the key must be a full-access key of the account (`view_access_key`; an implicit account not on chain yet is its key's) (`nep413`) | MyNearWallet's sign-message page in a popup | public key and signature |
  | Sui | personal message, Ed25519 / Secp256k1 / Secp256r1 (`sui`); zkLogin and multisig refused | Wallet Standard `sui:signPersonalMessage` | the signature |
  | Aptos, Movement | AIP-62 `signMessage` with the nonce, and the key must be the account's authentication key (legacy or single-key; an account not on chain is its address) (`aip62`) | Wallet Standard `aptos:signMessage` | public key, signature, full message |
  | Starknet | SNIP-12 revision 1 typed data (domain Cosmos Pay / SN_MAIN; the organization, the nonce cut to 31 bytes, the expiry), validated by the account itself (`is_valid_signature`, Cairo 0's `isValidSignature`) (`snip12`) | injected `window.starknet_*` (Argent X, Braavos) | no |
  | Cardano | CIP-30 `signData` (CIP-8 COSE_Sign1): EdDSA, the protected header names the address, the key hashes to its payment credential (`cip30`) | CIP-30 `window.cardano.*` | signature and key |
  | XRP Ledger | keypairs signature of the message's hex, the master key of the address (`xrpl`) | none (no browser standard) | public key and signature |
  | Bitcoin | BIP-322 simple (P2WPKH, P2TR, P2SH-P2WPKH) or BIP-137 (`bip322`, `signmessage`) | Unisat, OKX, Xverse, Leather | the signature |
  | Litecoin, Dogecoin, Dash, Zcash (transparent), Bitcoin Cash | the wallet's legacy signmessage with the coin's own magic (`signmessage`) | none | the signature |

  The chain reads (NEAR, Aptos, Movement, Starknet) go to `WALLET_PROOF_*_RPC_URL`
  (`src/lib/wallet-proof-env.ts`, public mainnet endpoints by default); a node that cannot be reached
  answers 503, never "wrong signature". TON's proof domain and NEAR's recipient are the platform's
  host; TON wallets read `/api/wallet-proofs/tonconnect-manifest.json`. The browser side is
  `src/lib/wallets/prove.ts` (Freighter, Solana, EVM) and `src/lib/wallets/prove-networks.ts` (the
  rest, with `src/lib/wallets/standard.ts` for the Wallet Standard), in this app rather than the
  SDK's `@cosmosapp/pay_sdk/wallets`, since an SDK change reaches this repository only once it is
  published. Tested against signatures made by each network's own libraries
  (`tests/unit/fixtures/wallet-proof-vectors.json`, `walletProofs.test.ts`, and every network through
  the dispatcher in `orgWallets.test.ts`), SEP-53's vectors and web3.js's `personal_sign` example.
- **Only an address that cannot sign a message is added by its address, typed twice**
  (`addedByAddress`: a Bitcoin or Litecoin P2WSH address, a P2SH address on Dogecoin, Dash, Bitcoin
  Cash or Zcash, a Zcash unified address, and every Aleo address), by members holding
  `wallets:create`, stored as `provider: "address"` and listed as added by address. Rows stored as
  `address` before 2026-11-16 stay as they are. **Aleo is address-only by decision** (product
  owner, 2026-11-16): the only verifier of its signatures, snarkVM's WASM (`@provablehq/wasm`), is
  GPL-3.0 and was declined; never add it back. Aleo signing is a possible follow-up only with a
  verifier under a compatible licence.
- **A Stellar wallet is added with a signed XDR, not a connected wallet** (product owner,
  2026-10-27: people hand over a signed XDR). `ConnectWalletForm`'s Stellar branch takes the address
  and a name, then the proof transaction (`src/lib/wallets/wallet-proof-xdr.ts`: the challenge's
  message hashed into a manageData entry, sequence 1, never valid) signed with Freighter in one
  click or in any wallet and pasted back (`signedXdr` on the connect route, no `provider`); either
  network's signature counts, since it applies on neither. `src/lib/wallets/signed-xdr.ts` checks a
  signed XDR in both the browser and the server, without Node's `Buffer` (a page has none). Solana
  and Monad still prove through their wallets' message signatures.
- **Payment forms choose, they never take a typed address**: the payment link's destination and the
  private payment's recipient are a `WalletSelect` of the organization's wallets on that network
  (whoever may connect wallets gets "connect another" inline, in the form, never a dialog on a
  dialog; the others are told someone with permission can do it in Settings). **The routes enforce
  it**: `POST /api/payment-intents` and `POST /api/zk-payments` answer 400 for an address that is
  not one of the organization's wallets (`orgHasWallet`), failing closed if the table cannot be
  read. Requests made with an API key straight to the Payments API are not affected.

### Linking a Discord server

- **Settings > Discord links a server to the organization** (`components/DiscordLinks.tsx`, routes
  under `src/pages/api/organizations/[id]/discord/` and `src/pages/api/integrations/discord/callback.ts`,
  the pure rules in `src/lib/discord-link.ts`, tested in `tests/unit/discordLink.test.ts`). The
  callback mints an API key for the organization and hands it to the bot over a signed request; the
  key never reaches a browser and is never stored here, only its id and its SHA-256.
- **Least privilege** (`DISCORD_KEY_SCOPES`): `payments:read/write`, `webhooks:read/write`,
  `products:read`, `activity:read`. The bot's commands that need more (swaps, liquidity and vaults,
  plugins, fiat, customers, editing products) answer 403 with the missing scope; an organization that
  wants them links a key of its own with the bot's `/setup`.
- **No takeover**: a server linked to another organization is refused (`linked_elsewhere`) until it
  is unlinked there, checked before any key is minted and again in the save's transaction; replacing
  this organization's own link takes the delete permission of the old key's environment
  (`replace_forbidden`). An old key that cannot be revoked is said on Settings (`warning=old_key_kept`)
  and in a notification, never left in the log.
- **`DISCORD_BOT_LINK_URL` is https, or http on a loopback host, with no path** (the bot verifies
  the signature over its own `/links` path): anything else turns linking off (503 `not_configured`)
  and logs why once.
- **Every unlink goes through `src/lib/discord-unlink.ts`**: the bot is told with
  `DELETE /links/{guildId}` and `{"apiKeySha256"}` in the signed body (a 404 or a 409, linked since
  with another key, is fine), then the key is revoked, then the row goes, failing closed. Settings'
  unlink, deleting the organization and removing the wallet a link pays into all use it; the wallet
  removal needs the key's delete permission too (409 without it).

### The Cosmos Explorer link (GET /api/explorer/account)

- **The Cosmos Explorer (explorer.cosmospay.lat, a separate app) reads a signed-in person's
  organizations, their wallets and their latest 50 charges here**, server to server: its server
  calls `GET /api/explorer/account` on the VPS's loopback with the person's Authentik access token
  (`Authorization: Bearer`), issued to the explorer's own OAuth2/OIDC client. No cookie, and **no
  CORS from any origin** (`src/lib/server-only-routes.ts`, checked in the middleware before the
  allowlist and localhost); it may also answer on the platform's public host, where the token is the
  only thing that admits a call. Route `src/pages/api/explorer/account.ts`, the rules in
  `src/lib/explorer/` (pure, tested in `tests/unit/explorerToken.test.ts` and
  `explorerAccount.test.ts`), the mock in `src/lib/mock/handlers/explorer.ts`.
- **The token is checked here** (`token.ts`, jose): RS256 only, signature against the issuer's JWKS
  found through its discovery document (cached; an unknown key id refetches it, which picks up a
  rotation), exact `iss` (`EXPLORER_OIDC_ISSUER`), `aud` exactly `EXPLORER_OIDC_CLIENT_ID`, `exp`
  required and `nbf` honoured with 30 s of leeway, `sub` an Authentik user UUID. Any token problem
  is 401 `invalid_token`, never which check failed; an issuer that cannot be reached is 503
  `explorer_auth_unavailable`; either variable unset is 503 `explorer_link_disabled`.
- **The caller is found by `sub` only, never by email** (`account.ts`): both Authentik providers use
  `sub_mode=user_uuid`, so the explorer's `sub` is the `accountId` of this platform's
  `account` row with `providerId = "ak"`. No row, or rows of two users, is nobody (200 with empty
  lists). A non-UUID `sub` is refused before the lookup, so an `ak` row keyed by an email (from before
  2026-10-31) can never be reached.
- **It answers what the dashboard shows that member, no more**: every organization they own or
  belong to (`listForUser`), those organizations' wallets (mainnet network ids: a wallet records no
  test network), and the charges of their own Payments API consumer, mainnet and sandbox, newest
  first (`cosmos.list`, the list the Payments view reads; payments belong to the account that made
  them, not to the organization). A charge's `organizationId` is the organization whose wallet
  receives it (null for one paying elsewhere, made with an API key); its `product` is the one
  product whose name is the link's message (what "sell" writes), else null. A Payments API source
  that fails or takes over 5 s leaves its rows out and adds `"partial": true`. The JSON is the
  explorer's contract, not the API's envelope (errors are `{ "error": "<code>" }`), with
  `Cache-Control: no-store`. Rate limits (`src/lib/rate-limit.ts`): 300 a minute per address and
  600 for everyone before the token is checked, 30 a minute per person after.
- **The explorer's network ids** (`networks.ts`: `stellar`, `stellar-testnet`, `solana-devnet`,
  `ethereum-sepolia`...) map from `NetworkId` and the tier; a network the explorer does not index
  (Bitcoin, NEAR, Tron...) is `network: null`.

### Public swaps (no account)

- **Product owner: Cosmos Pay offers public swaps and a public swap API without an account.**
  `/swaps` exists on the gateway and on the company site (`DUAL_PATHS` in `hosts.ts`: each domain
  serves its own, the platform redirects to the gateway): `src/pages/payments/swaps.astro` (a gateway
  content page: section bar, page header) and `src/pages/site/swaps.astro` (its own header, the
  institutional skin), both rendering `components/cosmos/swaps/PublicSwaps.tsx`: the dashboard's
  swap widget and screens on `publicSwapApi`, USDT0 out of Stellar with its networks (from the API)
  and a "send USDT0" that preselects the pair, the public API in three `curl` calls, the questions.
  The pages load `dashboard.css` (scoped to the widget's classes) and `public-swaps.css`. The nav's
  Products menu links it (`localHref` keeps it on the company site there).
- **The browser calls the gateway with the shared public key** (`GET /v1/public-key?env=prod`,
  keyless): commission is the public consumer's plan's (`swapFeePct("community")`, shown on the page
  with the offered plans' range, `swapFeeRange()`), and the server confines the key to quoting, creating, submitting and reading a swap by
  its id. **Every visitor shares that key**, so a record it creates comes back with a `publicToken`
  that only its creator holds: `publicSwapApi` keeps it in memory (never in the URL) and sends it as
  `X-Record-Token` to read, submit or report that record; without it the server answers 404. The
  gateway's CORS `allow_headers` lists `X-Record-Token` (`src/utils/apisix.ts`), or the browser
  cannot send it. **The gateway's CORS must list both origins** (`COSMOS_API_CORS_ORIGINS`:
  `https://payments.cosmospay.lat` and `https://cosmospay.lat`, as its default and `.env.example` do;
  an environment that sets its own list adds them and restarts, since the routes sync at boot), or the
  widget cannot reach it from either page. A local test needs the local origins in that list too.

### Swaps from the dashboard

- **The swap form is the standard swap widget** (`components/SwapWidget.tsx`, in the dialog that
  "New swap" opens from `views/SwapsView.tsx`'s filter row, framed by it (`.swap-modal`); the
  view starts with its figures as every one; product owner: "stop making flat forms"): "You pay" and "You receive" wells
  with a big amount and a token button naming its network, a flip between them, the quote updating on
  its own (debounced) with its details folded under the rate, the accounts the route needs, one
  button whose words say what is missing, and a slippage popover. The token picker
  (`components/TokenPicker.tsx`) lists the tokens on every network, searchable, by network, with
  official logos where they exist (`TokenMark`, else a neutral monogram) and each network's mark
  (`NetworkMark`) on its heading and in the network filter.
- **Token and network logos are Vite assets** (`src/assets/logos/{tokens,networks}`, product owner,
  2026-10-27: icons must not reload all the time). `@/lib/logo-urls` (`tokenLogoUrl`,
  `networkLogoUrl`) turns the manifest's file names into fingerprinted `/_astro/` URLs, which the node
  adapter serves with `max-age=31536000, immutable`; a file under `public/` goes out with
  `max-age=0` and is revalidated on every load. Render a logo through those two, never the
  manifest's value. The landing's brand files stay in `public/media/brands`.
- **Each side offers only what can be swapped** (product owner, 2026-10-26: some assets are not
  compatible). "Pay" lists `canPayWith` tokens (an OFT-only USDT0 destination never is one);
  "receive" lists `receivableFrom(from)`, the pairs `routeFor` settles in this environment. A new
  source keeps the other side only while the pair has a route; flipping needs a route back. The
  catalogue also drops what NEAR Intents no longer trades (`tradesOnNear`: no price, or tagged
  deprecated; it quotes none of those), as the Payments API's asset list does.
- **Tokens and routes are `src/lib/swap-catalog.ts`** (tested): NEAR Intents' list joined with the
  environment's Stellar assets and the verified Solana / Monad presets. Within Stellar, Solana or
  Monad a pair goes through that chain's market (the Stellar DEX in both environments, Jupiter and
  Kuru Flow on mainnet); between networks, or within any other network, through NEAR Intents. Until
  both addresses are in, a NEAR Intents pair shows an estimate from the listed prices (`priceUsd`,
  indicative), then the firm quote.
- **Every NEAR Intents network the Payments API validates is offered** (about 35: EVM chains,
  Bitcoin-family, XRP, Tron, TON, NEAR, Sui, Aptos, Starknet, Cardano, Aleo...; `NETWORK_NAMES` in
  `src/lib/chains.ts` names them). A deposit on a network with a wallet-link standard gets a link;
  elsewhere `depositUri` is null and the detail shows the address, memo and QR.
- **One list for every swap**: the swaps on each chain, the cross-chain ones and USDT0's transfers
  together, newest first, filtered by status group, type (on one chain / between chains / USDT0
  bridge), network and date. The old `?view=crossChainSwaps` opens it filtered to cross-chain; the
  sidebar has no separate entry.
- **The widget and the screens a swap opens take a `SwapApi`** (`src/lib/swap-api.ts`): `orgSwapApi`
  (the organization's proxies under `/api`) in the dashboard, `publicSwapApi` (the gateway with the
  shared public key) on the public swap pages. Same bodies (the Payments API's), so one widget
  (`components/SwapWidget.tsx`) and one set of screens (`components/SwapDetails.tsx`,
  `SwapRecordDetail`) serve both.
- **USDT0 out of Stellar** (`src/lib/usdt0.ts`, proxies `/api/usdt0/*`, OpenAPI tag USDT0): USDT0 on
  Stellar to USDT or USDT0 on a network LayerZero's OFT reaches (`GET /v1/usdt0/routes`: 21 today,
  native USDT on Ethereum, USDT0 elsewhere) is its own route in the catalogue (`routeFor` kind
  `usdt0`, ahead of NEAR Intents): 1:1, no slippage, LayerZero's fee in XLM, the seventh decimal
  stays on Stellar (the OFT shares six). The holder signs one Soroban transaction (any Stellar
  wallet, or SEP-7), the screen follows the LayerZero message to its destination. Stellar mainnet only (USDT0
  does not exist on testnet), no Cosmos Pay commission. Networks only USDT0 reaches are named in
  `OFT_NETWORK_NAMES` (`src/lib/chains.ts`), never in `NETWORK_IDS` (that is NEAR Intents' set).
- **Stellar swaps, Solana / Monad swaps, cross-chain swaps and liquidity are non-custodial**: the
  Payments API builds the transaction, the person signs it in a wallet, the dashboard submits the
  signed envelope. Nobody's key ever reaches this app.
- **Every compatible wallet signs in one click** (`components/WalletSign.tsx` over
  `src/lib/wallets/find.ts`, which loads the SDK's `@cosmosapp/pay_sdk/wallets` on first use):
  Stellar wallets (Freighter through `@stellar/freighter-api`, LOBSTR through its signer API,
  Albedo, xBull, Rabet, the hosted or installed Cosmos Pay Wallet listed first, and Hana, Klever,
  OneKey, Bitget, Cactus Link, D'CENT and Scopuly from the providers they inject), every EVM
  wallet that announces itself (EIP-6963: MetaMask, Rabby, Coinbase Wallet...) and every Solana
  wallet (Wallet Standard: Phantom, Solflare, Backpack...). The block lists the wallets found
  (their own icons, else the official artwork in `public/media/brands`, else a monogram) and is not
  drawn when none is; a click connects the wallet, refuses another account than the transaction's
  source, then signs or sends. Stellar (`StellarWalletSign`: swaps, USDT0, liquidity) and Solana
  submit the signed transaction; **Monad wallets only send** (an EVM wallet never hands a signed
  transaction back), so the screen sends the approval first when the swap has one, waits for it to
  be mined, sends the swap and submits its `txHash` (`/api/swaps/{id}/submit` takes it; a 400
  "retry in a few seconds", the server's `transaction_not_found`, is asked again every 3 s, up to
  ten times, `isRetryLater`). A cross-chain deposit whose link is SEP-7 or EIP-681 is paid the same
  way and reported with its hash. The QR (SEP-7), the link and the paste box stay for every other
  wallet; on Monad the box also takes the hash of a swap sent elsewhere. Only a PENDING operation
  can be signed, and the swap's QR, link and unsigned XDR disappear once it was sent. **Two
  libraries are kept out on purpose:** the Stellar Wallets Kit itself (its hard dependencies,
  WalletConnect's appkit and HOT's `elliptic`, carry audit advisories with no fix, and CI's audit
  is zero-tolerance; the SDK reaches the kit's injected wallets directly), and Albedo's
  `@albedo-link/intent` until someone picks Albedo (imported, it takes over every `web+stellar:`
  link on the page through a document click listener).
- **Every create carries an idempotency key** (`idempotencyKeys()` in `dashboard/helpers.ts`): the
  same terms keep their key, so a double click or a retry gets the swap already built (the server
  answers 409 to the same key with other terms). The proxies forward `idempotencyKey` in the body.
- **The Stellar form** sends the source asset (XLM unless another one with its issuer), the
  destination account (empty: the source) and a numeric memo (MEMO_ID).
- **Cross-chain (NEAR Intents) is mainnet only**: the sandbox lists assets and prices (a dry quote);
  opening a swap needs Production. Solana (Jupiter) and Monad (Kuru Flow) swaps are mainnet only too.
  Never fund one to test it: Stellar testnet with a Friendbot account is the end-to-end check.
- **Locally, a plan commission needs its recipient** (`NEAR_INTENTS_FEE_RECIPIENT`,
  `SOLANA_SWAP_FEE_WALLET`, `MONAD_SWAP_FEE_WALLET` on the community server) or the server answers
  503 misconfigured. A local server can set `SWAP_COMMISSION_DEV_WAIVER=true` instead: it waives
  (and logs) the commission; the boot refuses it in production.

### Fiat: P2P on-ramp and off-ramp

- **The sidebar's Fiat group holds On-ramp (`?view=onramp`) and Off-ramp (`?view=offramp`)**
  (product owner, 2026-11-05), both `views/P2pRampView.tsx` (`side` "buy" / "sell"): crypto bought
  with local money from P2P sellers, and sold for it to P2P buyers, through the Payments API's
  `/v1/onramp/p2p` and `/v1/offramp/p2p` (its `eldorado` plugin) behind the `/api/onramp` and
  `/api/offramp` proxies. BlindPay's view stays in the group, off with `DISABLED_VIEWS`; give it
  its own label before turning it back on.
- **Everything the marketplace's own window offers** (product owner: "every method of the widget,
  which has several currencies and networks"): every local currency with its payment methods, every
  network the market lists (`networks`, ten on mainnet, Arbitrum Sepolia alone in the sandbox) and
  every token on it, searched per network on the API (`GET .../p2p/tokens?chainId=&q=`; thousands
  per network, so never loaded whole), each network's main assets first and the tokens nobody uses
  after them (product owner, 2026-11-05; the API's `P2P_MAIN_TOKENS`, matched by address). Prices are local money per USD stablecoin, times the token's
  USD price (`tokenUsd`: a USD stablecoin without one counts as a dollar, the sandbox's test USDT).
- **The form is the swap widget's pattern** (product owner: "take the swap as the example"):
  `components/RampWidget.tsx` in the dialog the filter row's button opens: the two wells (the
  local currency's flag alone, `CurrencyMark`, product owner: "the flag is more than enough"; the
  token with its network's badge), the market price, replaced on its own by the firm quote once the
  order is complete (a 503 means the deployment has no integrator ids and the widget stops asking),
  the payment method, the account and one button that says what is missing. The view is the
  Payments table: figures counted from the sessions, search, currency, network and date filters,
  rows opening a `RecordDetail` with the hosted window's link.
- **A purchase fixes its delivery address in the hosted window; a sale never fixes one**: the
  seller connects the wallet that sends there. The dashboard connects no wallet. The tab is claimed
  on the click, before the session is created, so a popup blocker lets it through.
- Mock mode: `src/lib/mock/handlers/p2p-ramp.ts` over `p2p-ramp-market.ts`, the marketplace's
  market recorded on 2026-11-05 for both environments (each network's main assets, in the API's
  order, then a few others).
- **QR charges (`?view=charges`, `views/QrChargesView.tsx`, third in the Fiat group)**: a charge in
  local money shown as a QR, which the payer pays on `/fiat/{id}` (see "The payments domain") and
  the marketplace delivers to the organization's own EVM account. The Payments API's
  `/v1/onramp/p2p/payment-requests` (list, create, read, cancel) through the same `/api/onramp`
  proxy, so no route of its own. The Payments table (figures counted from the list, status,
  currency, network and date filters, rows opening the detail); the detail draws the API's QR only
  when it is a PNG data URL (`safeQrDataUrl`) and the link only when it is that charge's
  `/fiat/<id>` (`safeChargeUrl`), reads an open charge every 5 s until it is paid, and cancel asks
  first. "New charge" is a dialog in three steps: the amount in local money (two decimals, at least
  the market's minimum) with the market price's estimate of the token; the token on its network and
  the receiving account, one of the organization's EVM wallets (Monad's, proven with a
  `personal_sign`, are plain EVM accounts with the same address on every EVM network) or a typed
  address checked against its EIP-55 checksum (the one place a payment form takes a typed address:
  the server does not verify it either, so the hint says it must be an account the merchant controls
  on that network); then the description (one line, 140 characters) and how long it can be paid
  (1 hour, 24 hours, 7 days, 30 days), with who does each step once the QR is shown. The checks are
  `src/lib/qr-charges.ts` (`tests/unit/qrCharges.test.ts`, which also holds the mock's answers
  against `docs/openapi.json`'s `P2pPaymentRequestEntity`). A charge reads `processing` while a
  bank transfer's token is on its way (followed like an open one, but no QR, link or cancel), and
  the detail lists the ways the payer has (`methods`) and, once paid, how (`paidMethod`).
  **Bank transfers need the organization's own account** (product owner, 2026-11-12: the money lands
  in the seller's name): `components/TransferAccountCard.tsx` under the figures reads
  `GET /v1/onramp/transfer/account` through `/api/onramp` (none, pending, in review, approved with
  its alias and CVU to copy, rejected with the reason) and activates it in a three-step dialog
  (holder: person or company, name, CUIT/CUIL for that kind of holder, a person's date of birth;
  contact; address; phone, city and postal code optional, as on the server), `payments:create` only; pending and in review link the provider's hosted
  verification form and refresh. A server without the rail or with it off (404, 501, 503), or a
  failed read before any account was read, draws no card at all (`transferAccountReadFailure`):
  never a standing error for a rail the organization cannot turn on. Checks in `src/lib/transfer-account.ts`
  (`tests/unit/transferAccount.test.ts`). One account per consumer and network (Sandbox and
  Production each have theirs); its routes are the API reference's "Bank transfers" page (the
  server's `bank-transfers` tag, in `TAGS` of `docs/scripts/transform-spec.mjs`).
  **The entry shows only where the server has charges**: they ship with a Payments API release,
  so the shell reads the list once per environment (`take=1`, kept for the session) and keeps
  "QR charges" out of the sidebar and the search until that read goes through or the route itself
  refuses it (`chargesAvailable` in `src/lib/qr-charges.ts`: a 404, 501, 503, any other 5xx or no
  answer keep it out), and a `?view=charges` link on such a server opens the overview. Not a
  `DISABLED_VIEWS` entry: it turns on by itself once the server ships the routes.

### The payments landing

- **The gateway is several pages** (multi-page layout, product owner, 2026-10-25: "so not
  everything is in one place"). `/` is the home a cold visitor converts from: the hero with two
  risk reducers under its buttons (no monthly fee on Starter, testnet with no real money), the
  logos, what changes, how it works, the three ways to start, the plans, four security facts,
  the first four questions and the final call, with the main call to action repeated after
  "what changes" and "how it works" (`InlineCta.astro`). Each topic in full has its page,
  listed once in `src/lib/payments/site-pages.ts` (routing in `hosts.ts`, `robots.txt`,
  `sitemap.xml`): `/integrations` (options with the live demos, the developers' code, the
  three paths), `/use-cases` (businesses, the comparison with cards), `/security`, `/fees`
  (plans and calculator; `/pricing` is the company site's), `/compare` and `/faq`. A sticky section bar
  (`Subnav.astro`) under the general nav links them (`SECTION_PAGES`) and ends with the main call to action.
  **One page per network a payment settles on** (`NETWORK_PAGES`: `/stellar`, `/solana`, `/monad`, `/arc`,
  `NetworkPage.astro`), answer first: the link standard, the wallets, how a payment is matched,
  where the money goes, the test network, the presets (read from `stellar-assets.ts` and
  `chains.ts` through `src/lib/payments/network-pages.ts`, never written), the plans' rates, the
  create-pay request (built from `docs/openapi.json`'s shape and tested against it) and its own
  questions, which its JSON-LD repeats as an FAQPage. They are not in the section bar: the footer's
  "Networks" group (every domain), the home's networks marquee and the other network pages link them.
  Settlement time is said only where the copy already states it (about 5 seconds on Stellar).
  **The guides** (product owner, 2026-11-01): `/learn` lists them (`LEARN_PAGES`, `GUIDES` and
  `GUIDE_DATES` in `site-pages.ts`) and each is `/learn/<slug>` (`src/pages/payments/learn/`,
  `src/components/payments/learn/GuidePage.astro`), answer first: the header's lede answers the
  question the title asks in two or three sentences, then the blocks `GUIDE_CONFIG`
  (`src/lib/payments/learn/index.ts`) orders (sections, numbered steps, the network comparison built
  from `chains.ts`, `network-pages.ts` and `plans.ts`), its questions, related guides and the final
  call. Copy in `src/lib/payments/learn/<lang>.ts`, one file per language mirroring `en.ts`; links
  are keys of `learn/links.ts` (the gateway's pages, docs pages that exist, and the primary source
  of any claim about another company or a standard it publishes: Circle's pages, SEP-7, the Solana
  Pay spec and EIP-681, listed in `SOURCE_LINKS`). No legal, regulatory or tax content, no figure that is not a
  product fact (product owner). Each guide shows its last update, and that date is its JSON-LD
  `dateModified` and its sitemap `lastmod`: change `GUIDE_DATES` with the text. JSON-LD: the page,
  its BreadcrumbList (Overview > Guides > the guide), an Article or TechArticle by the shared
  Organization, an FAQPage only for questions it shows; never a HowTo (Google retired its rich
  results; the numbered steps stay on the page; the smoke test fails on one); the hub is a
  CollectionPage with the guides' ItemList. `tests/unit/paymentsLearn.test.ts`
  keeps every title within 60 characters and every description within 155 in all seven languages.
  The section bar ends with the hub, the footer's Resources > Guides leads to it, and /faq, the
  network pages and /integrations link guides (`GuideLinks.astro`).
  **`/compare`** sets each rate beside the published one it is 75% of (see "Plans"). Under it,
  "beyond the rate" sets Cosmos Pay beside Stripe's stablecoin payments on documented facts only:
  who can accept them, where a payment settles, Stellar and Monad (`STRIPE_STABLECOINS`,
  `BEYOND_ROWS`). Per the product owner (2026-11-01), the page shows only differences in Cosmos
  Pay's favour and never a provider whose rate beats ours. Stripe's 1.5% and NOWPayments' 1% are
  left out for that reason, and Coinbase Business and Binance Pay because they publish no
  merchant rate. `paymentsCompare.test.ts` fails on a rate or price in that block.
  It is the first thing under the nav on every page, the home included (product owner: no
  waiting for it), so there the hero starts under it instead of running up under the nav. Its
  links hover as the general nav's do (an underline sweeps in), and the repeated call to action
  sits close to the section it follows (the section above gives up most of its bottom padding;
  below it keeps its own). Two sections on the same canvas in a row share one gap (half each)
  instead of adding their paddings;
  each content page opens with `PageHeader.astro` (its h1, one line, a clay render).
- **Every section is a component** in `src/components/payments/landing/sections/`, reading
  `landingData(lang, layout)` (`data.ts`: the pure `landingContent` of
  `src/lib/payments/landing-content.ts`, the words, lists, rates and code the sections draw and the
  pages' Markdown versions read, plus the links and logo files); `layout` "multi" turns topic
  anchors into page links (`links`). Teaser variants: `<Pricing compact>` (no calculator), `<Security compact>` (four
  facts), `<Faq limit={4}>`, `<Faq bare>` (heading for assistive tech only, under a page
  header). The page behaviour is `src/scripts/payments/landing.ts` (`startLanding()`), the head
  extras `LandingHead.astro`. Pinned stages stick under the nav and the section bar
  (`--subnav-h`); the script reads where each stage sticks. On a phone the section bar scrolls
  sideways and the script centres the current page in it.
- **Search engines get every language, at one URL each.** An indexable gateway page is English
  at its bare path (also its x-default and its `hreflang="en"`) and every other language at
  `?lang=<code>`; `?lang=en` is a 301 to the bare path, and a bare path never changes language
  in place (a visitor who prefers another one is redirected: see "one address per language").
  `src/lib/seo/lang-urls.ts` (re-exported by `src/lib/payments/seo.ts`) builds those URLs for
  everything that names them (`pageUrl` drops `en`): the canonical (each version names itself),
  the hreflang links and `og:locale` (+ alternates) in `PaymentsLayout`, `robots.txt` (each page
  with any query string), the sitemap (one entry per language, each with its alternates),
  llms.txt and the JSON-LD. The company site works the same way (below). **When a page last
  changed** is `src/lib/seo/page-dates.ts` (tested): the date it states (the terms, each guide),
  else the newest git commit among its **own** sources (the page, the sections only it draws or
  that draw its content, its data such as `plans.ts` or `compare.ts`), else the build; the guides'
  hub also takes the newest guide's date. Shared chrome (nav, footer, section bar, final call,
  `PageHeader`, `data.ts`, `landing-content.ts`, layouts, structured data) never dates a page.
  **A catalog counts by its blocks, never as a file**: `landing-i18n.ts`, the platform's
  `messages/<lang>.ts` and the guides' `learn/<lang>.ts` (`CATALOG_FILES`) hold many pages' copy,
  so a page names the blocks it reads in the language shown (`landing-i18n.ts#es.faq`,
  `messages/fr.ts#default.about`), each dated by `git blame` (the newest commit touching one of
  its lines; comments and uncommitted lines date nothing; `catalogLinePaths` reads the keys by
  indentation, two levels under the top-level object). A new page or section adds its sources
  there. `scripts/page-dates.mjs` reads it all once per build (one `git log` over `src`, one blame
  per catalog; empty in a shallow clone such as CI's, so every page then dates to the build) for
  the `virtual:page-dates` Vite plugin in `astro.config.mjs`. It is each page's WebPage
  `dateModified` and its sitemap `lastmod` on both hosts, and **/faq, /compare and the network
  pages show it** under their lede (`PageHeader` byline, `pages.updated` in the seven languages,
  `updatedByline` in `page-dates-build.ts`; their Markdown versions say it too).
  `StructuredData.astro` (rendered by `LandingHead`) emits one JSON-LD graph per page: the shared
  Organization (`src/lib/seo/org.ts`), WebSite, the page (`["WebPage", "FAQPage"]` on `/faq`, with
  the questions the page shows, and its `dateModified`), a BreadcrumbList matching the breadcrumb
  `PageHeader.astro` draws over a content page's title, a Service on `/` (with `areaServed`: Latin
  America and worldwide, as the copy says) and on `/swaps`, and on `/fees` the plans' Product.
  **The plans are one Product node** (`plansProductNode`, `@id` `https://cosmospay.lat/pricing#product`,
  its offers pointing at the company site's `/pricing`), identical on `/pricing` and `/fees`: an
  Offer per plan that states a price in `src/lib/plans.ts`, Starter at 0 a month with its rate per
  payment in words (a percentage plus a fixed part is no price of its own), Essentials and Growth
  at their monthly fee, Enterprise (custom) none. Only what the page and `plans.ts` say: no
  ratings, reviews or claims beyond them. The wallet's SoftwareApplication carries no
  `softwareVersion` (a number written by hand goes stale with the next release). Each indexed page names its own
  share card (below); payment links keep the brand card.
- **Every indexable page of the company site and the gateway has its own share card in each of
  its languages** (og:image, twitter:image and the page's JSON-LD image; product owner, 2026-11-01):
  a 1200x630 PNG of the page's own h1 in that language (the words its Markdown version opens with;
  the gateway home's two hero lines with the black highlighter on its marked words), the brand's
  lockup (`public/brand/lockup-cosmos-pay-mono.svg`, never typed), the host's label after it on the
  gateway ("Payments") and the host at the foot. Two skins, as the hosts look: the company site is
  BRAND.md's black panel with the title in Open Sauce One Light and the brand's ribbon
  (`public/brand/cinta.png`) on the right; the gateway is the institutional skin (its canvas and
  black ink, SemiBold at the pages' tracking, solid colours only). **No generative step:** what a
  card says is `src/lib/seo/og-images.ts` (pure: the cards come from the registry the sitemap reads,
  `indexable.ts`, so a new page gets its card in every language; `/tos` has two, the company `/swaps`
  names the gateway's), drawn by `src/lib/og/` (HarfBuzz through `harfbuzzjs` shapes every run,
  so Hindi conjuncts and vowel signs come out right, and draws the glyphs as paths; `@resvg/resvg-js`
  rasterises the SVG; both pinned) from the brand's own WOFF2 files in `public/fonts` (decoded by
  `wawoff2`) with per-grapheme fallback to Noto Sans Devanagari and Noto Sans SC
  (`@fontsource-variable/*`, pinned, OFL; Chinese loads only the slices a title needs). A title is
  set as large as fits three lines, its lines balanced, never splitting "Cosmos Pay", never
  starting a line with closing punctuation. **A title that does not fit, or a character no face
  has (tofu), fails the build** with the page and language named. `npm run og:build`
  (`scripts/build-og-images.mjs`, run by `build`, `build:app` and `predev` before astro) writes the
  cards to `src/assets/og/` (git-ignored) and redraws only the cards whose words, renderer, brand
  files, fonts or pinned versions changed (`manifest.json` there; about 4 s for all 135 from
  scratch). Vite fingerprints them under `/_astro/` (`src/lib/seo/og-image-urls.ts`, like
  `logo-urls.ts`), so they are cached a year as immutable and a changed title is a new URL; the
  payments robots.txt allows `/_astro/` already. Without the drawn cards (a server built without
  og:build) a page falls back to the brand card (`/og-image.png`, the company site and the
  platform) or the hero's poster (the gateway). Payment links, `/pay` and previews keep the brand
  card. `tests/unit/ogImages.test.ts` lays out every card in every language (fit and glyphs) and
  checks each title against the page's h1; `npm run test:smoke` asks every address of both
  sitemaps for its tags and fetches every card (200 image/png, 1200x630, immutable).
- **The company site (cosmospay.lat) speaks every language at its own address too**: the
  middleware sets `locals.lang` for the `site` area as for payments (an indexable page's language
  is its address, English at the bare path) and the site pages read it, never the cookie.
  `/swaps` is canonical on the gateway (`src/lib/seo/cross-host.ts`): the product owner keeps
  both pages, so the company one names `payments.cosmospay.lat/swaps` (same language) canonical,
  lists no hreflang and is not in the company sitemap. `CosmosLayout` emits, for a
  site page, the canonical per language, the hreflang links (+ x-default), `og:locale` with its
  alternates, and the page's titles and descriptions come from `src/lib/seo/site-meta.ts`
  (seven languages; `/swaps` uses its catalog's `swapsPage.metaTitle`). A page whose text exists
  in fewer languages declares them (`langs`, `PAGE_LANGS`: `/tos` is English and Spanish); its
  other versions name the English one canonical. Its JSON-LD (`src/components/site/StructuredData.astro`)
  is the shared Organization, WebSite, WebPage and BreadcrumbList (`breadcrumb`), plus the
  page's own nodes (`schema`): the Payments API, the SDK and the wallet on `/`, the plans'
  Product on `/pricing`; `/about`'s page node is an AboutPage (`pageType`) about the Organization. A language picked in the nav sets the cookie and rewrites the address
  (`?lang=<code>`, or the bare path for English: a script in the layout's head, and `langSearch`
  in `SiteNav` for the pages that reload), so a reload keeps it. `preloadImage` names the page's LCP image per
  theme; the home's is the wallet section's figure, not the hero's ribbon.

- `/` on payments is `src/pages/payments/index.astro`: server-rendered, copy in
  `src/lib/payments/landing-i18n.ts` (seven languages, parity-tested), rates read from
  `src/lib/plans.ts`. It and the content pages are the indexable payments pages (robots `Allow` per page, sitemap).
- **A highlighted word uses the Stellar Snap's highlighter, in black** (`.pl-hl`, the product
  owner's choice over lime or the corporate blue): a solid block behind the words, painted left
  to right, white ink on it; inverted in dark mode (white block, black ink). A pseudo-element,
  not a gradient. Today: the hero's "stablecoins" and the final call's.
- The hero runs up under the nav (`margin-top: -73px`) and fills the first screen at every size;
  below 900px the copy comes first and the video under it, and the title stays on two lines.
  Check it at real viewports (screen minus browser bars and taskbar: 1920×947, 2560×1307,
  1536×730, 1366×625, 1280×585, tablets, 390 and 360 phones), not only at a maximised window.
- The hero's background is the coin-ramp video (`public/media/coin-ramp*.{webm,mp4}` + poster),
  anchored right. It multiplies onto the light page; in dark mode it is inverted with its hue
  turned back and lightens onto the page, so the hero follows the theme. It **plays on its own for
  everyone** (the product owner's call, the one exception to reduced motion), pauses only off
  screen, and always has its pause button (WCAG 2.2.2). It has no `autoplay` and preloads nothing:
  `landing.ts` starts it once the page has loaded and the browser is idle, so the poster is the
  first screen and the video never competes with it. Its container must not get a z-index: a
  stacking context would cut the video off from the background it blends with. Its fade-in
  makes it one anyway, so it carries the page colour (`--bg`) for the video to blend with;
  without it a lighter band shows behind the white frame.
- Its sections follow how crypto gateways present themselves (reviewed: Stripe, CoinGate, BitPay,
  NOWPayments, Triple-A, BVNK, Cryptomus, CoinPayments, Coinbase Business, MoonPay Commerce,
  Alchemy Pay, Fireblocks): hero, the networks / assets / wallets strip, benefits, a comparison
  with cards and bank transfers, three integration paths (no code, hosted, API), how it works,
  integration options, use cases by business (WAI-ARIA tabs), security, developers, pricing, and
  the FAQ with the final call.
- **Integration options** (`#integrations` on `/integrations`; `#designs` stays as an anchor
  inside it for old links; each card is `#integration-<key>`) replaced the checkout-designs
  gallery at the product owner's request: a grid of cards (two columns from 1024px, one below;
  no tabs between options), and **every option runs a demo on the page**, because "view code"
  and "read the docs" alone showed nothing (product owner, 2026-10-25). The pay button and the
  embedded checkout are the embed script's elements in `demo` mode (the button opens
  `/preview/classic` in a popup, drawn over a store page; the embedded one logs the
  `cosmospay:*` events it fires beside it); the hosted checkout picks one of the four designs
  (radio buttons as a segmented control) and opens its `/preview/{design}` in a new tab; payment
  links is a form that draws what the payer sees; API and SDK is a console that prints the
  request, the 201 and the webhook, one per press of its button. Plugins (WooCommerce, Shopify)
  are "coming soon", not built, and link to the contact form. Their sample data is
  `src/lib/payments/integration-demo.ts` (pure, tested: the API's real shapes, sample values
  shortened with an ellipsis); their behaviour `src/scripts/payments/integration-demos.ts`
  (text through textContent, code through highlight.ts's tokens, one status region per demo
  for what the visitor's action changed; nothing changes on its own).
- **The code sits behind a Demo / Code tab pair inside each card** (WAI-ARIA tabs, the page's
  `[data-tabs]` script) instead of a disclosure: the old "view code" fold widened its card (the
  subgrid column was `auto` and the code `max-content`) and pushed the row apart. Both panels
  share one grid cell, the hidden one `visibility: hidden` (with `!important` against the base
  reset's `[hidden] { display: none !important }`), so switching never moves the page; every
  part of the card keeps `min-width: 0` and a long line scrolls inside its `pre`. Each panel is a
  size container, so the demos rearrange for the card's width (`@container`, never the viewport).
- **"How it works" and the use cases are pinned** on screens of at least 1000×700 (`data-pin`,
  wired by the page script): the section's stage is `position: sticky` under the nav inside a
  runway of `--n` steps of plain height (35svh per step), and the scroll position picks the
  step, so nothing hijacks the wheel or the keyboard; a use-case tab scrolls to its own step.
  While pinned, a "Step 2 of 4" counter and a segmented bar sit beside the heading, and each
  screen rises in zooming while the previous one leaves upwards. Smaller screens get
  the plain grid / tabs.
- **Every code window on the three domains is highlighted** (product owner, 2026-11-03: no plain
  monochrome code) by `src/lib/highlight.ts`, a small tokenizer for bash, TypeScript, JSON and
  HTML (`tests/unit/highlight.test.ts`), drawn three ways: `Code.astro` on the payments pages
  (the raw code stays in `data-raw` for the copy buttons); `components/cosmos/ui/CodeTokens.tsx`
  in the React views (the company terminal, the integration mock, the Solutions modal, the public
  swap calls, the dashboard's JSON blocks: `CopyBlock lang="json"`, the activity log's props),
  imported by path, not through the ui index, so the docs nav never pulls it in; and spans built
  from the same tokens in the browser (the API demo's console). No highlighting library and no
  HTML strings. The colours are `cosmos.css`'s `.tk-*` rules over `--tk-*` tokens that follow the
  theme; a window whose surface keeps one tone in both themes adds `.code-on-dark` (BRAND.md's
  editor colours) or `.code-on-light`. A new code window uses one of these, never plain text;
  opaque values (a payment URI, an XDR) stay plain. The samples in `data.ts` are template
  literals indented like the code around them: wrap each in `dedent()`, or every line after the
  first shows two stray spaces.
- **The FAQ and the final call are separate sections** in the multi-page layout (the product
  owner asked to see them apart); `.pl-closing` (one canvas for both) remains for the single page.
- **The landing's dark mode is the dashboard's** (product owner, 2026-11-06, replacing the navy
  tint it had: "the dashboard's dark colours must apply to the payments landing's dark mode too"):
  `.pl` redefines no colour token in dark, so the canvas, the alternate sections, the cards, the
  lines and the highlights are institutional.css's neutral dark, the dashboard's (`--bg` #0C0C10,
  `--surface` #15151B, white hairlines). The dashboard's tertiary blue still marks progress,
  checks and the current tab there. Never bring back a landing-only dark palette.
- **The sections show the product, not only text** (the product owner found text-only sections
  flat): as those gateways do, each one carries a piece of the interface:
  `src/components/payments/landing/Mock.astro` draws them with the page's tokens (a confirmed
  payment, the card-payout race, the protected payment's states, the instant/protected flow with a payment
  travelling the wire, a payment link, the checkout, an SDK call, one screen per step, a paid
  order per business, an explorer card). They are decorative (`aria-hidden`): everything they
  say is in the section's text too, and their figures are examples, never claims. Benefits are a
  bento (wide and narrow cells swapping per row); the developers' code has REST / TypeScript SDK /
  Webhook tabs (the same `[data-tabs]` script as the use cases); pricing has a fee calculator
  (rates parsed from `plans.ts`, the protected payment's surcharge as a switch, a logarithmic slider); the final
  call carries the brand's astronaut (`public/brand/astronauta-telefono.svg`, inverted in dark
  mode). **Images too, not only drawn UI** (the product owner asked for images after the
  mock-ups): the brand's astronauts on the comparison table (none by the benefits heading: the product
  owner removed that one), by the
  FAQ and in the final call (`.pl-art`, inverted in dark mode; none in pinned sections or by
  code, where they crowded the content); 3D clay renders from 3dicons (CC0,
  github.com/realvjy/3dicons) behind the benefit cards, in security and by the calculator
  (`.pl-3d`; white clay vanishes on a white card, so there it sits on a canvas-tone tile); and a
  CC0 photo per use case (StockSnap, found through Openverse; the IDs are in the page's
  frontmatter), in black and white (the product owner's choice), with that business's paid
  order over it. They live in `public/media/landing`.
  Use only CC0 / public-domain material or the brand's own (no attribution-bound licences, no
  third-party logos in a photo); Unsplash and Pexels sit behind bot checks, so search Openverse
  (`api.openverse.org`, `license=cc0`). Each mock-up is a size container, so its parts rearrange for the room it gets (the
  protected payment's states stack when narrow). Their wrapper class is `pl-mk--<name>`, a modifier, so it
  never clashes with a part's `pl-mk-*` class.
- **Two settlement modes, as the product owner offers them: instant** (straight to the merchant's
  address) **and protected payments** (the payment is held in a smart contract until the order is
  delivered, then released to the merchant's wallet; never with Cosmos Pay). A protected payment
  costs 1.95% per payment on top of the plan's rate (`PROTECTED_PAYMENT_FEE_PCT`), and a refund is
  returned less the same fee. The mechanics shipped as the Community Server's `trustless-work`
  plugin, with three release models chosen per payment (the buyer confirms and releases; the
  merchant releases; the buyer approves and the merchant releases) and three policies for when the
  delivery deadline passes (manual review, automatic refund, automatic release). "What changes"
  carries both modes (benefits + the "two ways to settle" cards), and so do the comparison,
  pricing and the FAQ; the hero lede names neither (no internal mechanics in the hero).
- **Naming rule (product owner, 2026-11-02): never "escrow" in copy; Trustless Work's own API terms
  only in code that calls it.** Merchants and buyers do not know the word, so every surface says
  protected payment (pago protegido, pagamento protegido, paiement protégé, geschützte Zahlung,
  सुरक्षित भुगतान, 受保护付款), and a sentence that explained escrow says what happens in plain words
  (the payment is held until it is released). Identifiers say `protected` too
  (`benefits.protected`, `settle.protected`, `faq.protected`, `calc.protected`,
  `comparePage.protected`, `pricing.ratesRows.protected`, `pl-mk--protected`). The word stays only
  in the provider's name, Escrow.com (`ESCROW_COM`, `comparePage.escrowCom`), and in the benefit's
  render `public/media/landing/3d-escrow.webp`, whose published address was kept.
- **Protected payments are presented as available, with no "coming soon" label anywhere**
  (product owner, 2026-11-03; it replaces the 2026-11-01 rule that labelled them coming soon). The
  register is corporate, like Stripe's: short declarative sentences, benefit first, no
  parentheticals, no hedging, no internal mechanics in the hero. Where the payment waits is a smart
  contract in every language (contrato inteligente, contrat intelligent, Smart Contract, स्मार्ट
  कॉन्ट्रैक्ट, 智能合约), never "on-chain contract". No component adds a label beside them (the
  benefit and settle cards, the calculator's switch, /compare's and /pricing's rows; the `soon`
  catalog keys are gone), the comparison's "protection on orders" row shows a check like every
  other row Cosmos Pay offers, their FAQ is in the present tense and llms.txt names them like any
  other service. "Coming soon" stays only where it marks something not built yet (the e-commerce
  plugins' tag). Kept from before: no JSON-LD lists protected payments as an Offer.
  `tests/unit/noEscrowWord.test.ts` fails on any catalog string (gateway, guides, checkout, embed,
  platform; all seven languages) that says "escrow" (or एस्क्रो, 担保) outside Escrow.com, or that
  names protected payments beside the language's "coming soon"; `seoLlms.test.ts`,
  `seoLlmsFull.test.ts` and `seoMarkdown.test.ts` check the same in both llms.txt, both
  llms-full.txt and every page's Markdown.
- **Only checkable claims**: no customer logos, volumes, certifications, licences or uptime
  figures until they are real. Every product claim in the copy is checked against the dashboard
  and the community server (e.g. the dashboard sets amount, memo and message, not an expiry).
  The card column of the comparison states the usual case and carries a footnote saying so.
- **Custody claims hold for every service** (SEO re-audit, 2026-11-01): never "nobody holds your
  funds" or "nothing passes through Cosmos Pay". Payments settle to the merchant's own address on
  Stellar and Solana; on Monad each goes to a deposit address made for it, which can only
  forward it to the merchant (less the relay's fee), and Cosmos Pay holds no key to it (the
  community server's `PaymentForwarder` / `PaymentSplitForwarder`); a swap on one network is one
  transaction the wallet signs, one between networks waits at a NEAR Intents deposit address
  until NEAR Intents settles or refunds it. So the claim is "Cosmos Pay never holds the funds",
  with the Monad deposit address and the swap's deposit address described where they apply
  (catalogs and llms.txt alike), never naming who runs them: copy says "a deposit address made for
  the swap, until it settles or is refunded" (see "Never name a provider" above).
- **Counts are computed, two of them** (`withNetworkCounts` and `NETWORK_COUNTS` in
  `src/lib/chains.ts`, never "35+"): `{n}` is how many networks Cosmos Pay works with (every network
  a payment settles on, `PAYMENT_NETWORK_IDS`, Arc included) and `{swapN}` how many its swaps reach
  (`NETWORK_IDS`, no Arc). A sentence about where Cosmos Pay works or where a payment settles says
  `{n}`; one about swaps, a payer swapping first, moving funds between networks or the wallet says
  `{swapN}`; a sentence about both names each ("{n} networks, with swaps across {swapN} of them").
  Every surface that fills one fills both (`fillPageCopy`, `guideCopy`, `NETWORK_VARS`).
- **Cosmos Pay works with every network of its swap platform, never "three networks"** (product
  owner, 2026-11-03): copy, the FAQ first, presents the whole collection (`NETWORK_IDS`), not
  Stellar, Solana and Monad as if they were the only networks Cosmos Pay serves. The FAQ counts it
  with `{n}` and names it with `{networks}` (both filled in `landingContent` from
  `PAYMENT_NETWORK_IDS`, Arc included, the names joined with
  `Intl.ListFormat` in the page's language), and its second question, "Which networks does Cosmos
  Pay work with?", lists them all. **No settlement exception in presenting copy** (product owner,
  the same day, when the hero and the FAQ still said "Stellar, Solana, Monad and every network our
  swaps reach" and "settles on Stellar, Solana or Monad": "por qué no haces lo que te pido?"): the
  hero, every FAQ answer, search descriptions, the company site's ledes, footer and nav, pricing and
  About say "{n} networks" or "every network we work with", and the customer "pays from any of
  them"; they never list the three first. The gateway's FAQ links no network pages beside its title
  (`Faq.astro` lists the other ones only on a network page) and /faq's related guides end with the
  cross-chain swaps guide. The company home's figures are the network count and zero chargebacks
  (`STAT_VALUES`), never "3 networks". Stellar, Solana and Monad are still named where the text is
  about them: the network pages, the guide comparing them, a guide's step that only one network
  allows (an open amount, Monad's required amount, the wallet standard per network), private
  payments (Stellar only), the dashboard's forms and the wallet. `tests/unit/networksCopy.test.ts`
  fails on a hero, FAQ answer or company-site lede that names two of the three, in any language, and
  `seoMarkdown.test.ts` checks the networks answer names every network and leaves no placeholder.
  **The rule covers every surface** (product owner, 2026-11-03: "en todo"): the payments landing,
  the company site, the dashboard, the guides, the search titles and descriptions, llms.txt, the
  JSON-LD (`schema.ts`), the terms and the docs home. **Every string of the gateway's catalog can
  carry `{n}` and `{swapN}`**: `landingContent` fills them across the whole catalog (`withNetworkCount`), except the
  step counters (`counter` keys, whose `{n}` is the step). On the company site `{n}` is filled only
  where the component passes it (Solutions, the API cards, `/swaps`' facts, About's
  `facts.networksValue` and `products.items[].d`; every guide string through `guideCopy`; llms.ts
  and schema.ts in code); anywhere else the copy says "every network we work with" in the
  language's own words, never a number. Unchanged on purpose: what the Cosmos Pay Wallet holds (a
  wallet for Stellar, Solana and Monad), the agent skill's description (`agent-skills.ts` repeats a
  pinned SKILL.md byte for byte), the comparison of the three networks a payment settles on, and the
  SDK and API reference under `docs/content/docs/{sdk,api}` (generated: fix them at their source).
- **Search descriptions stay within 160 characters** in every language on both hosts:
  `pageMeta(t, page)` (`landing-i18n.ts`) is a gateway page's title and description (its `meta`
  and lede, `{n}` filled) for both `PaymentsLayout` and `LandingHead`, and
  `tests/unit/metaDescriptions.test.ts` reads every indexable page's description from the source
  the page uses and fails over 160 code points, on a leftover placeholder, a dash or a duplicate.
- **Networks, assets and wallets run as three marquees, and only the marquees show** (the
  product owner removed the visible title, row labels, the SEP-7 note and the pause button): what a
  payment settles on (Stellar, Solana, Monad and their assets), the networks and tokens NEAR Intents
  swaps between (`NETWORK_IDS` with a logo, plus a few stablecoins and wrapped BTC), and the
  wallets, Pollar among them (its brand kit's blue mark on light pages, the white one on dark, and
  only ever beside its name, as the kit asks). Stellar, Solana and Monad in the first row link to
  their pages, for the pointer only (`tabindex=-1`: the moving copy is `aria-hidden`).
  **Every row runs at the same speed** (product owner): `landing.ts` sets each row's duration
  from the width of one set (48 px/s), so a longer row loops more slowly instead of moving
  faster. Two identical sets slide by half the track; the moving copy is `aria-hidden`, and a visually
  hidden title, row labels and list carry the names. Hovering a row holds it; like the hero
  video they run for everyone, reduced motion included (the product owner's call). **Logos are official artwork only**, full colour, in
  `public/media/brands`: USDC, XLM, SOL from cryptocurrency-icons; Freighter, LOBSTR, xBull,
  Albedo, Rabet from the Stellar Wallets Kit; Phantom and Solflare from their Solana
  wallet-adapter icons; Monad and EURC from Trust Wallet's assets; Arc's network icon from Circle's
  Brand Kit (its terms are in `src/assets/logos/networks/SOURCES.md`). Single-colour marks (Stellar,
  the Cosmos isotype) are inline in currentColor (`Mark.astro`) so they follow the theme. Never
  draw an approximation of someone else's logo. **Every token and network logo** (the landing's
  swap row, the dashboard's `TokenMark` everywhere an asset shows) comes from the generated manifest
  `src/lib/token-logos.ts` (`tokenLogo` / `networkLogo`, tested in `tests/unit/tokenLogos.test.ts`):
  96x96 WebP files in `public/media/{tokens,networks}`, each with its source and licence in that
  folder's `SOURCES.md` (Trust Wallet's assets, MIT; the projects' own brand kits; token lists
  that name an official icon). `scripts/fetch-token-logos.mjs` refreshes the set (never during the
  build) and refuses CoinGecko and CoinMarketCap images. A token without official artwork keeps a
  neutral monogram. It also covers the P2P ramps' main assets on every network (`RAMP_TOKENS`, the
  Payments API's `P2P_MAIN_TOKENS`) and their networks (Celo, World Chain with World's mark,
  Blast). **The ramps' long tail is the one exception** (product owner, 2026-11-06: every asset
  gets an icon): a chain lists thousands of tokens, so a token the manifest lacks shows the logo
  the marketplace's list names (`logoUrl` from GET .../p2p/tokens, `TokenMark fallbackSrc`,
  loaded with no referrer), never CoinGecko's or CoinMarketCap's (the API drops them), and its
  monogram when there is none or it fails to load.
- **Typography and structure stay quiet** (design-skill pass, 2026-10-24): no labels above
  headings, headings in one colour with no accent word, no all-caps labels, numbering only for
  real sequences ("how it works"), no arrows on buttons or links, no rows of icon cards (an icon
  sits over a fact, not in a card), no resting shadows; surfaces differ by tone (`--bg` /
  `--surface`), lines only where they carry structure.
- **Motion is wanted** (the product owner's call: "animate everything you can"): the hero comes
  in line by line, every `data-reveal` block rises in the first time it scrolls into view
  (`--i` staggers siblings), the steps' track draws, checks pop, tabs and FAQ answers slide open,
  the logos run, and each mock-up plays when its block arrives (rows one after the other, ticks
  pop, bars fill; the flows and the approve button keep moving). A mock-up's resting state is its
  finished one. **Every figure counts up digit by digit** the first time it comes into view
  (`data-odo`: each digit a strip of 0–9 that spins and settles, left to right, accelerating;
  a visually hidden copy keeps the figure readable to assistive tech). Reveals hide content only under `html.pl-anim`, set by an inline head script
  that removes it again after 2.5 s if the page script never loads, so the page is complete
  without JavaScript. Only opacity, translate and scale animate, and **all of it runs for
  everyone, reduced-motion settings included** (the product owner's call, as for the video).
- **Besides the buttons' ink, the only blue effect is a 3D render's own hover** (product owner,
  after trying blue cards, blue entrance pops and a blue payment travelling the flows: "quita
  los efectos azules, solo déjalo en el 3d"): its clay takes a faint tertiary blue (a filter) and it leans in; the card
  around it does not change. Entrances, completions and the flows keep their own colours.

### The contact form

- **The final call on every gateway page carries a contact form** (product owner), beside the
  main button (`FinalCta.astro`, anchored at `#contact`). It posts to `/contact` on the payments
  domain (`src/pages/payments/contact.ts`); the rules are pure and tested in
  `src/lib/payments/contact.ts` (`tests/unit/paymentsContact.test.ts`).
- **It works without JavaScript**: the page comes back at the form with
  `?contact=sent|invalid|limited|failed`, shown in its live region; with the page script it posts
  in place (`Accept: application/json` answers `{ status, errors }`) and marks the wrong fields.
- **Only this origin may post** (Astro's `checkOrigin` is off app-wide, so the endpoint checks
  `Origin` itself). A script is answered "sent" and nothing goes out: the honeypot field
  (`website`) filled in, or a post under 3 s after the page rendered. One network sends at most
  five messages per 15 minutes, keyed on `cf-connecting-ip` (Cloudflare overwrites it) else the
  connection, never X-Forwarded-For or X-Real-IP (a client writes those). Past sixty an hour from
  everyone together the form points visitors at the public address and logs a warning (a circuit
  breaker: forged keys cost the form, never the way to reach the team). In memory: one process.
  For a firm per-network limit nginx should accept only Cloudflare's addresses, so
  cf-connecting-ip cannot be forged. The body is read
  up to 20 KB, whatever Content-Length says. One-line fields refuse line breaks, so nothing a
  visitor types can become a mail header.
- It emails `CONTACT_EMAIL` (else the gateway's public address, `CONTACT_ADDRESS`) through
  `src/lib/mailer.ts`, the visitor as the reply-to, their words as text (escaped in the HTML part).
  With no mail transport configured the visitor is told to write to that address instead.

### Embedding a payment (pay button and embedded checkout)

- Merchants paste `<script src="https://payments.cosmospay.lat/embed/cosmos-pay.js" defer>` and
  `<cosmos-pay-button link="…">` (opens the hosted checkout in a popup, no iframe) or
  `<cosmos-pay-checkout link="…">` (draws a compact checkout inline, in shadow DOM, from the
  public read). Attributes: `link`, `lang` (en/es/pt/fr/de), `theme` (light/dark/auto). Docs:
  `docs/content/docs/embed.mdx` (+ es/pt/fr/de). The payments pages still refuse framing.
- `src/embed/` is bundled by `scripts/build-embed.mjs` (esbuild, one IIFE) into
  `public/embed/cosmos-pay.js`, git-ignored and built before `astro build` (and in `predev`).
  It inlines `PUBLIC_PAYMENTS_URL` and `PUBLIC_PAYMENTS_API_URL`: another environment means
  another build. The smoke test requires the file to be served.
- **The contract is `src/lib/payments/embed-protocol.ts`:** the hosted checkout posts
  `{ source: "cosmos-pay", type: "status", id, status }` to `window.opener` (targetOrigin `*`,
  allowed only because id and status are public) and nothing else: never the URI, address or
  amount. The button accepts a message only from the payments origin, from the popup it
  opened, for its own link. It re-dispatches `cosmospay:status` / `cosmospay:paid`; those are
  UI hints, and the merchant confirms payment server-side (webhook or API).
- The inline checkout validates with `parsePaymentLink` and writes text only. Its strings copy
  the checkout's wording (`src/embed/i18n.ts`, enforced by `embedI18n.test.ts`): change both
  together. Element fields must not shadow `HTMLElement` properties (`lang`, `id`). A `demo`
  attribute shows a sample nothing can pay, with no request (the button opens
  `/preview/classic`; the inline checkout adds a button that stands in for the payer: pressed,
  it plays confirming → paid and stays there; pressed again, it starts over, as
  `DEMO_SEQUENCE` in `options.ts` says). It never changes on its own: an auto-playing loop broke
  WCAG 2.2.2 and made screen readers announce every state forever. The button stays in place
  from "simulate" to "play it again", so keyboard focus is never lost. The landing's live
  demos use it.
- Locally, load the script from a `*.cosmospay.localhost` page: Vite's dev server refuses a
  cross-site `<script>` from `localhost` (403). Production serves it without that check. It
  carries no SRI hash because it is updated in place.

### The merchant fee (B2B on top of Cosmos Pay)

- **Product owner (2026-10-26): every service takes a merchant fee**, so an organization can
  resell Cosmos Pay to other businesses and charge its own customers: a percentage (bps, up to
  10%) and/or a fixed part, paid on-chain to a wallet it names, apart from the plan commission;
  each request chooses whether the recipient pays it (taken from the amount) or the payer (on
  top). The Payments API owns the rules (`merchantFee` on its routes, `src/common/merchant-fee/`
  over there); where a chain cannot split a payment natively it is a contract of our own.
- **Live in the API on every service:** payment links on all three chains, swaps on all three
  (Stellar, Jupiter, and Kuru through `contracts/MerchantFeeSwapRouter.sol`), cross-chain swaps,
  private payments (a third confidential transfer), liquidity (bps of each asset) and USDT0
  (through the Soroban wrapper `contracts/soroban/usdt0-fee-wrapper`, which also carries Cosmos
  Pay's plan commission: without it a USDT0 transfer charges none, and the dashboard shows the
  commission only when `feeAmount` is above zero). The two contracts are the operator's to deploy
  on mainnet (`KURU_MERCHANT_FEE_ROUTER`, `USDT0_FEE_WRAPPER`);
  until then those routes answer `merchant_fee_unsupported`. B2B goes straight to the API: the
  dashboard's own forms are for the organization's operations.
- **Dashboard:** the payment link form's "more options" has the merchant fee, on every chain:
  percentage, fixed amount, the wallet (a `WalletSelect` of the organization's wallets on the
  link's chain, never a typed address; EVM ones compared whatever their case) and who pays it. `POST /api/payment-intents` takes `merchantFee`
  (`src/schemas/merchant-fee.ts`) and refuses a fee wallet that is not one of the
  organization's (`orgHasWallet`), as it does the destination. The payment's view lists the fee.
- **A Stellar link with a merchant fee cannot be one SEP-7 `pay` link** (that pays one
  account): the server stores the hosted checkout as its `uri`, and the public read answers
  `merchantFee` and `payerAccountRequired: true`. The checkout (`PayerStep.astro` in every
  design, `checkout.ts`) then asks for the payer's Stellar account (typed, or Freighter's),
  calls the keyless `POST /v1/payment-links/{id}/transaction` (`buildPayerTransaction`), and
  shows that envelope's QR and `web+stellar:tx` link, or has Freighter sign it and submits it to
  Horizon (`submitSignedTransaction`). Until then there is no QR, and never the manual transfer:
  paying by hand would skip the fee and leave the link unpaid. The amount shown is what the
  payer sends (`payerTotal`: the fee added when the payer pays it), with a line naming the fee.
  The embedded checkout opens such a link's hosted checkout in a new tab.
- **The gateway's keyless payment-links route allows POST** (`PAYMENT_LINKS_METHODS`), for
  that build. An environment whose routes were synced before needs a resync (the platform's
  boot does it) or the checkout cannot build the envelope.
- **The checkout reports what the payer does with a wallet** (product owner, 2026-10-27: the
  progress must see the wallet open, close and send): `reportCheckoutEvent` posts
  `walletOpened`, `walletClosed` or `sent` to the keyless `POST /v1/payment-links/{id}/events`
  (same route, POST), and the owner's read answers `checkoutWalletAt`, `checkoutWalletClosedAt`
  and `checkoutSentAt`. The extension and Freighter report for themselves (`signWithFreighter`'s
  `onOpen` runs once Freighter is there); a wallet link or the web wallet counts as opened when
  the page blurs or hides within `WALLET_OPEN_MS` of the click, and as back without paying when
  the page shows again and, a ledger later, the link is still open. Informational only: the
  status still follows the chain. `PaymentRecordView`'s progress draws created, on the page,
  wallet (open, or a warning when it came back without paying), sent, paid; only the furthest
  step is live.
  **A reported `sent` is never the chain's word:** the keyless route takes it from anyone
  holding the link, so "Payment sent, confirming" stays SUBMITTED's; a report reads "not on the
  network yet" for `SENT_REPORT_MS`, then turns into the warning "send not confirmed".
- `parsePaymentLink` refuses a malformed fee and a `payerAccountRequired` link that is not a
  Stellar link with a fee and an amount, and only then accepts an `https` `uri` (never used as
  a wallet link).
- **A Solana link with a merchant fee is a Solana Pay transaction request**
  (`solana:https%3A%2F%2F…/solana-pay`): the wallet asks the API for the transaction with both
  transfers. `URI_SCHEMES.solana` takes that shape and a transfer request, nothing else. The
  checkout hides the manual transfer for it, as for Stellar; a **Monad** link's deposit address
  splits the fee itself, so its manual row stays and shows the total (`payerTotal`).
- **Private payments:** a ZK payment with a merchant fee carries `merchantFee` (its amount and
  wallet) in the public read. `ZkCheckout.tsx` then makes a third confidential transfer after
  the commission (the "merchantFee" step, only when there is one) and confirms with
  `merchantFeeTxHash`; `parseZkCheckout` voids a payment whose fee is malformed, and
  `confirmZkCheckout` sends no hash that is not one.

### Checkout designs

- Four designs: `classic`, `split`, `ticket`, `card` (`src/lib/payments/checkout-themes.ts`).
  The community server stores the choice per payment intent as `checkoutTheme` (create, `PATCH
  /v1/payment-intents/{id}`, the public read). `parsePaymentLink` draws `classic` for a value it
  does not know: the field is cosmetic and never invalidates a payment.
- `src/components/payments/Checkout.astro` serves every design as a `<template>`;
  `src/scripts/payments/checkout.ts` mounts the link's one and fills every `data-slot` occurrence,
  with events delegated on `#checkout`. A new design is: a template in
  `src/components/payments/checkout/`, its CSS in `checkout.css`, the value in `CHECKOUT_THEMES`
  here and on the server, a thumbnail `public/media/designs/<name>.svg`, and its name and
  description in the payments catalog's `designs`.
- `/preview/{design}` draws a design with `src/lib/payments/preview.ts`'s sample: nothing on it
  can be paid (the QR encodes a "sample" notice, the URI is empty, wallet buttons are inert).
- The dashboard picks the design when a link is created and changes it from the link's detail
  (`CheckoutDesignPicker`, through the PATCH proxy).

### ZK payments as a service

- **People see "private payments", never "ZK"** (product owner, 2026-10-25: people don't know what
  ZK payments are): every catalog string, page title, API message, Swagger tag and docs heading says
  private payments (pagos privados, pagamentos privados, paiements privés, private Zahlungen, निजी
  भुगतान, 隐私支付). `zk` stays only in identifiers: routes, keys, file names, the
  `ZK_PAYMENT_SUCCEEDED` event and code comments.
- **What it is**: confidential payments on Stellar, the amount hidden on-chain (Pedersen
  commitments, UltraHonk proofs verified on-chain), built on OpenZeppelin's Confidential Token
  (`stellar-confidential` 0.8.0) and the TypeScript SDK `stellar-confidential-token-sdk` (MIT,
  unaudited; pinned to commit `aad1706`, the product owner approved the dependency). Cosmos Pay
  operates its own confidential token (wrapping XLM) with its own auditor registry, so it holds the
  auditor key every account on the token is registered under. **Commission: 0.18% per transaction**
  (18 basis points, `src/lib/zk/amounts.ts`, tested; the Payments API is the authority), taken from
  the payment: the payer pays the amount, the merchant receives it minus the commission, Cosmos Pay
  the commission. **Testnet only for now**; a network without it answers "not available".
- **Flow**: the dashboard's ZK payments view (`views/ZkPaymentsView.tsx`, Payments group) creates a
  payment through `/api/zk-payments` (OpenAPI-registered); the payer pays on the ZK checkout
  `payments.cosmospay.lat/zk/{id}` (`components/cosmos/zk/ZkCheckout.tsx`): Freighter connects, the
  confidential key is derived from two SEP-53 signatures (`src/lib/zk/derive-key.ts`) on every
  connect and never stored (a reload asks for the signatures again; `ZkWallet.connect` also removes any
  key an earlier version left in sessionStorage), the account registers if needed, public XLM is deposited and
  merged if the confidential balance is short, then two confidential transfers (the net amount to
  the merchant, the commission to Cosmos Pay's fee account) and `POST /v1/zk-checkout/{id}/confirm`
  with both hashes. The server decrypts both amounts with the auditor key and marks it paid.
  Retries never pay twice (the sent hashes are kept). **A private account is a customer's Stellar
  wallet** (product owner, 2026-10-27: they are customers' wallets, with no limit on how many; the
  organization's own wallets, in Settings, only take its fee). The payment's recipient is one of
  them: the create body names `customerId` and `recipient`, and `/api/zk-payments` refuses a recipient
  that is not a Stellar wallet of that customer (`cosmosCustomers.get`); an optional `merchantFee`
  (percentage and/or fixed XLM, from the amount or on top, as on a payment link) must go to one of the
  organization's Stellar wallets (`orgHasWallet`), and the dialog shows the split the API makes
  (`zkSplit` with `ZkMerchantTerms` in `src/lib/zk/amounts.ts`: the commission on the amount, the
  fee's percentage rounded down). The accounts are **a view of their own, "Private accounts"**
  (`views/ZkAccountsView.tsx` with `components/ZkAccountPanel.tsx`, beside Private payments in the
  sidebar; product owner, 2026-10-27: separate the two views; no bare "connect Freighter"):
  figures first (the accounts and sub-accounts, the customers holding them, the private payments
  they received), then the **"Private accounts" table** (product owner, 2026-10-27: the same table
  format as every list). **Only accounts on the token's contract are listed** (product owner,
  2026-10-27: an account that is not on the contract is a public wallet, never a private account):
  every customer Stellar wallet (every page of `/api/customers`, 100 at a time) is read from the
  chain with no signature (`confidentialAccounts` in `src/lib/zk/wallet.ts`, 25 at a time) before
  the table shows, and only the registered ones are rows, with their customer, their balances (read
  only with the customer's signature, "view balances" in the cell, the row and the detail) and the
  private payments they received (a count that opens Private payments filtered to the account,
  `q`). A row opens the account's detail. Private payments reads the same customers
  (`useCustomerAccounts`) and the chain (`useRegisteredAccounts`) for its recipients, with no
  table of accounts. **"Create private account" asks for the
  signatures** (product owner, 2026-10-27: "añado mi pública y no me crea una privada"; the button
  and the dialog say create, the person passes the public account and the contract holds its
  private account): a **dialog in two steps** (`AddPrivateAccountModal`, the
  `CustomerFormModal` pattern with `FormSteps`; creating is always a modal): the account (a
  customer, new or already there, and one of their Stellar wallets not on the token yet or a new
  address), then the signatures: the account must exist on the network (`accountExists`, refused
  before any signature), the customer signs the key transaction, the browser proves the
  registration and the customer signs the register transaction; an account already registered
  is added with nothing to sign (the token keeps one confidential account per Stellar account, so
  nothing new can be derived for it, and one registered with the message root still receives
  private payments; only its balances do not open here). **The wallet is saved to the customer
  (`customers:create`) only after that**, so nothing public is ever listed. Each signature
  opens over the dialog, which cannot be closed while the work runs. **The second step reads the
  contract first and says which case it is**: no private account yet (it is created, "Request
  signatures and create"), or this public account already has one (since when and in which
  transaction, from the token's `register` event, `registrationOf` in `src/lib/zk/wallet.ts`; "Add
  the existing private account", no signature) or another one, a sub-account of the address
  ("Create another private account", the default: three signatures with the address, the
  sub-account's creation, its key transaction and its register). Which accounts are sub-accounts,
  and of which address, is read from the chain (`controllersOf`: the account's signers), never
  stored; a sub-account's actions are signed by its address (`XdrSigner`'s `signerKey`). The
  detail shows "Created on the contract" the same way, and "Signed by" for a sub-account. "Delete private account" (row menu and detail,
  `customers:edit`) removes the wallet from its customer, as the customer's detail does; the
  confidential account and its balance stay the customer's on-chain. **Nothing connects or opens a wallet** (product owner,
  2026-10-27: people hand over a signed XDR, not their wallet, and the wallet is the customer's, so
  never Freighter here): every signature goes through `components/ZkSignDialog.tsx`, the copy and
  paste half of the swap's signing (the XDR in a `CopyBlock` for the customer, the signed XDR pasted
  back, refused unless it is that transaction signed by the row's account, with a clock for the
  SDK's 180 s window). `XdrSigner` (`src/lib/zk/xdr-signer.ts`) is the
  SDK's signer. The confidential key comes from the signature of a fixed, never-valid **key
  transaction** (`keyTransactionXdr`: sequence 1, a manageData entry binding token and account), which
  any wallet can sign; **signed once** (product owner, 2026-10-27: one signed XDR from the customer;
  Stellar signatures are Ed25519, deterministic by RFC 8032, so a second one proves nothing). That
  root is Cosmos Pay's, not the protocol's SEP-53 signer root: an account created this way opens here,
  not in another client of the protocol. Anyone can ask a person to sign that public transaction, and
  the signature reads the account's private balances (it moves nothing); the dialog warns about it.
  **Cosmos Pay is non-custodial and stores no key material** (product owner, 2026-10-27), so no
  per-account secret is mixed into the root, and the API holds no part of the key: never add one
  server-side. `ZkWallet.connect` tries roots in order: the table passes the transaction root only
  (an account made with a message signature, the private checkout's with Freighter, says it was
  created elsewhere); the private checkout, which signs with Freighter: transaction, then message (product
  owner, 2026-10-27: an account created at the checkout must open in the table; one registered with
  the message root, by the checkout or by the table before it took signed XDRs, never does there).
  Then view balances, incoming to
  available, deposit and withdraw in the row menu and the detail (the amount in a dialog, the progress
  under the row or in the add dialog, with a clock while the proof runs). Without any private account
  the table says so and offers "add private account"; the create dialog then says no customer has
  one. The dialog's recipient is a select of the private accounts only (the server refuses an
  unregistered recipient anyway), and it waits until the chain was read. No separate account page.
- **Proofs are generated in the browser.** The private checkout is cross-origin isolated (COOP
  same-origin, COEP credentialless, set by the middleware on every `/zk` path of the payments domain,
  which owns the `/zk` prefix), so bb.js proves on several threads; the dashboard is not isolated and
  bb.js proves there on one thread with plain memory (a register proof took about 7 s headless), as
  it does in a browser that cannot isolate (Safari). `canProve()` only asks for WebAssembly;
  `provesInParallel()` says which mode applies. bb.js is **served by a route, not public/**:
  `/zk/bb/{version}/{file}`, on the payments domain **and the platform's** (`PROVER_PREFIX` in
  `hosts.ts`: bb.js starts its Web Worker from its own URL, which must be the page's origin)
  (`src/lib/zk/bb-assets.ts`) reads `node_modules/@aztec/bb.js/dest/browser` at the SDK's pinned
  version (`src/lib/zk/bb-version.ts`, `tests/unit/zkBbAssets.test.ts`) and adds the isolation
  headers its Web Worker needs (static files skip the middleware). Astro leaves `params` empty for
  that rewritten path, so the route reads the path. The SDK encodes contract arguments with Node's
  global `Buffer`, which browsers lack ("Buffer is not defined" on every register, transfer and
  withdraw): `src/lib/zk/buffer-global.ts`, imported first by `wallet.ts`, installs the `buffer`
  package's. `@aztec/bb.js` is aliased to a stub in Vite and
  loaded as native ESM by `src/lib/zk/bb-loader.ts`; noir's wasm packages are excluded from
  dependency pre-bundling. The development build exposes `window.__zkSelfTest(token, account)` in
  the private payments view: a real register proof with throwaway keys, no wallet or network.
- **What the pages read comes through the gateway, never this server**: the keyless route
  `<route>-zk-checkout` (`/v1/zk-checkout/*`: the payment's public view, the confirm call and the
  network's config; any origin, no credentials; `src/lib/apisix-keyless.ts`, tested). It has its own
  prefix because nothing under it needs a consumer; every authenticated ZK route stays under
  `/v1/zk-payments`. `src/lib/zk/checkout-api.ts` is the trust boundary (every field checked, the
  RPC must be https; tested).
- The landing presents it in the pricing lede and the FAQ ("What are private payments?").

### Other split-related notes

- **Every payment link's checkout URL** is `checkoutUrl(id)`, shown in `PayLinkDetail`.
- **`astro:env/client` in a component** reaches the docs build too (`sync-portal-ui.mjs` copies
  `src/components/cosmos` and the libs it needs), which cannot resolve it: the sync rewrites
  every such import to `docs/src/shims/astro-env-client.ts`. A new `PUBLIC_*` variable read by
  a component needs an export in that shim, and a new `@/lib/*` module those components
  import needs an entry in the sync's `COPIES`.

## Plans

- `src/lib/plans.ts` is the source of truth. **The free plan ("community") is no longer offered**
  (product owner, 2026-10-25): `PLAN_IDS` lists the plans offered today (starter, essentials,
  growth, enterprise) and drives every picker, the pricing page and self-service changes;
  `ALL_PLAN_IDS` adds the legacy community plan for stored values, limits, admin assignment and
  upgrade order. New accounts start on `DEFAULT_PLAN_ID` (starter; also `profile.plan`'s
  database default). Existing community rows were not migrated, and the shared public wallet key
  stays on community on purpose (its swap rate must stay the highest; see `public-key.ts`).
- Production leaves `ENABLED_PLANS` empty: every offered plan can be picked (product owner,
  2026-10-25). There is no free trial: plan buttons name the plan, never a trial.
- **An account never puts itself on a plan with a fee** (security review, 2026-11-11):
  nothing bills a plan yet, so `PATCH /api/account/plan` used to hand any account
  Enterprise's rates for free while `ALLOW_USER_PLAN_CHANGES` was on. A plan with
  `billed: true` in `plans.ts` (Essentials, Growth, Enterprise) is set by an operator
  (`PATCH /api/admin/users/{id}`) or, later, billing; a regular account may still move
  itself to Starter. Owners and admins may set any enabled plan. The rule is
  `src/lib/plan-change.ts` (tested); the plan modal turns a billed plan's switch into a
  request in Support and onboarding offers only `selfServicePlans`.
- **An API key's role is the server's, never the caller's** (security review, 2026-11-11).
  The Payments API reads `X-Consumer-Role: admin` as the platform's own key (no scope
  checks, KYC review sign-off, the fiat kill-switch), so no key minted here is `admin`
  and the consumer forwarder never sends it (`src/lib/api-key-role.ts`, tested). The
  dashboard's "Admin" key is full access to the organization's own resources: every
  scope of `COSMOS_SCOPES`, role `user`. A key labelled `admin` before that is forwarded
  as `user` with every scope.
- Starter is 1.5% + 18¢ per payment, no monthly fee. A rate shown anywhere comes from `plans.ts`
  or must match it.
- **A plan card lists only what the product does**: the pricing cards and the onboarding plan
  cards name rates, limits and features `plans.ts` and the dashboard back (no fraud tooling, no
  volume discounts, no "from" before a flat monthly price), in every language.
- **Every rate is 75% of the competition's, rounded down** (product owner, 2026-10-27), so each
  is at least 25% cheaper: payments from BitPay's tiers (2% / 1.5% / 1% + 25¢ → 1.5% / 1.12% /
  0.75% + 18¢; the monthly fees have no counterpart and stay), swaps from MetaMask's 0.875%
  (Starter and the public key 65 bps, then 26 / 13 / 7 on the same ladder as before), private
  payments from Railgun's 0.25% (18 bps, the server's `ZK_PAYMENT_FEE_BPS`), protected
  payments from Escrow.com's 2.6% (1.95%). A new rate keeps that rule and changes every surface together.
  Those published rates, the page each was read on and the date are `src/lib/payments/compare.ts`
  (the gateway's `/compare`; `tests/unit/paymentsCompare.test.ts` checks the 75% rule against
  `plans.ts`). Read them again on the providers' pages before changing that date; a rate that
  cannot be read on its provider's own page leaves the table.
- **Every service's rate is on the pricing surfaces** (product owner, 2026-10-27: the swap
  commission was on no pricing page). `/pricing` compares, per plan, the payment fee, the swap
  commission (`swapFeePct`), protected payments (`PROTECTED_PAYMENT_FEE_PCT`), private payments
  (`PRIVATE_PAYMENT_FEE_PCT`) and the merchant's own fee; each plan card, the payments site's
  `/fees` cards, the dashboard's plan comparison and the onboarding spec panel show the swap
  commission too, and the pricing FAQ quotes every plan's and the public key's. Copy carries
  `{placeholders}` filled from `plans.ts`, never a written rate.
- **A sentence that mentions a fee says how much it is** (product owner, 2026-11-03: "me dice la
  comisión, pero no sé cuánto es %"). The `/pricing` lede and its monthly-fee answer name
  Starter's rate (`{starterRate}`, filled by `pricingCopyVars()` in `plans.ts`, which also fills
  the swap rates; `tests/unit/pricingCopy.test.ts`), and each row of the `/fees` calculator shows
  the rate its fee comes from under it, the protected payment's surcharge included when ticked.
- **The swap form shows its commission in sight, in percent** (product owner, 2026-11-04: "en el
  swap no me aparece la comisión"). `SwapWidget` puts a "Commission" line under the rate, never
  only in the folded quote details: before the quote the rate the caller's plan charges
  (`feeBps`: the organization owner's plan from the dashboard, the community plan's on the public
  swap pages), then the quote's rate and amount; a cross-chain estimate takes the commission off.
  Every commission a person reads (the form, the swap, cross-chain, USDT0 and liquidity details)
  is a percent from `bpsPercent()` in `plans.ts` (`tests/unit/swapFeePercent.test.ts`), never
  "bps". The rate shown is the quote's, from the real gateway, also in mock mode (above).
- **A signed-in visitor's public swap pays their plan's commission** (product owner, 2026-11-04:
  "con mi plan debería reducirme la comisión"). On `/swaps` (gateway and company site),
  `PublicSwaps` asks `/api/organizations` once the nav's session says someone is signed in, keeps
  the organizations where they may open payments (`payments:create`), and swaps as one of them
  (`orgSwapApi(org, "prod", DEV)`: the platform's proxies with the session cookie), so the quote
  and the record carry that organization's plan's rate and the swap lands in its dashboard; with
  several organizations the swap form's settings (the gear, above the slippage) pick one, each with
  its plan's commission (`SwapWidget accounts`; product owner, 2026-11-05: not a select beside the
  form). Signed out, or with none, it is the public key.
- **The token picker writes no count** (product owner, 2026-11-05: "201 tokens" should not be
  written there): how many tokens it shows is a status for assistive tech only.
- **The landing always quotes on production** (product owner, 2026-11-04: "en landing siempre es
  cotización de producción, no de test"). The public swap page, signed in or not, uses mainnet
  (`"prod"`, the widget's `public` tier); never a test network there.
- **Cosmos Pay is sold as a service** (product owner, 2026-10-27): payments, swaps, a payment
  gateway and private payments. Cosmos Pay runs everything; an organization only names the wallet
  addresses that receive the money (and its own fee) and signs with its wallet. Copy never says
  an organization runs anything or uses keys of its own to offer them.
- **A plan has a standing** (`src/lib/plan-status.ts`, tested): `active`, `paused`, `past_due` or
  `suspended`, stored on the owner's profile (`profile.planStatus`, migration
  `20261026120000_profile_plan_status`, default active). Billing has no provider yet, so staff set
  it in the admin users view (`PATCH /api/admin/users/{id}` `planStatus`); a provider's webhooks
  will set it later. Organizations carry their owner's (`OrganizationSummary.planStatus`) and the
  overview's account card shows it. It changes nothing else yet (no feature is blocked).

## Rule: every API endpoint MUST be documented in OpenAPI/Swagger

The portal serves its own Swagger UI at `/swagger`, backed by `/api/openapi.json`
(`src/pages/api/openapi.json.ts` -> `src/lib/openapi/document.ts`). That reference is only
worth anything if it is complete: **an endpoint that is not registered does not exist as far
as the SDK, the docs and the consumers are concerned.**

So: **adding or changing a route under `src/pages/api/` is not done until the OpenAPI
registration for it lands in the same change.** No "I'll document it later": that is exactly
how the spec got to the state it is in (see *Current coverage* below). This applies to every
exported HTTP method of the file (`GET`, `POST`, `PATCH`, `DELETE`, `ALL`), each one its own
entry.

### Where the registration goes

Next to the Zod schemas of the module, in `src/schemas/<module>/openapi.ts`.
`src/lib/openapi/auto-load.ts` picks it up with a `/src/schemas/**/openapi.ts` glob, so there is
**no central list to edit**, creating the file is enough. Follow the existing shape in
`src/schemas/api-keys/openapi.ts` (session auth + params + body) and
`src/schemas/swaps/openapi.ts` (query params, several response schemas).

```ts
import { errors, jsonOk, registerRoutes, sessionSecurity } from '@/lib/openapi/route-helpers';
import { z } from '@/lib/openapi/zod';

registerRoutes([
  {
    method: 'get',
    path: '/api/products',          // Astro route, with {param} instead of [param]
    tags: ['Products'],
    summary: 'List products',
    description: 'One sentence on what it does and who may call it.',
    security: sessionSecurity,      // or bearerSecurity for APISIX-proxied routes
    request: { query: z.object({ org: z.string().openapi({ param: { name: 'org', in: 'query' } }) }) },
    responses: {
      200: jsonOk(productListSchema, 'ListProductsResponse', 'Products fetched successfully'),
      401: errors.unauthorized,
      500: errors.internalError,
    },
  },
]);
```

### Non-negotiables

- **Import `z` from `@/lib/openapi/zod`**, never from `zod`, in the registration AND in any
  module whose schemas it documents (`src/schemas/*.ts`). `@/lib/openapi/zod` is what runs
  `extendZodWithOpenApi`, and **with zod v4 that extension is not retroactive**: a schema
  constructed before it runs has no `.openapi()` method at all, so the call throws
  `.openapi is not a function`. Under `astro dev` the import order usually hides this; the
  production bundle reorders modules and it fires there, on the one route that serves the
  spec. `registry.register()` is not a way around it (it calls `.openapi()` internally).
- **Wrap every JSON response in the envelope helper** (`jsonOk` / `jsonCreated`), never a bare
  data schema. The API always answers `{ data, code, status, message }`; a spec that documents
  the payload alone is a spec that lies, and "Try it out" in Swagger then shows a mismatch.
- **Errors come from `errors.*`** (`badRequest`, `unauthorized`, `forbidden`, `notFound`,
  `internalError`); register the statuses the handler can actually return.
- **Path params**: `[id]` -> `{id}`, `[...path]` -> `{path}`, `/index.ts` -> the directory path.
  The string must match the real URL exactly or Swagger's "Try it out" hits a 404.
- **Query and path params need `.openapi({ param: { name, in } })`** or they are dropped from
  the generated document.
- **A new tag needs a line in the `tags` array of `src/lib/openapi/document.ts`.** An
  undeclared tag still renders, but ungrouped and undescribed at the bottom of the page.
- **Give realistic `example` values.** The examples are what people copy into their first call.
- **Intentionally undocumented routes are named, with their reason, in the `EXCLUDED` map of
  `scripts/check-openapi-coverage.mjs`** (today two entries: `/api/auth/{all}`, Better Auth's own
  handler, and `/api/nav-session`, the nav's read of who is signed in). Silence reads as an oversight; a one-line reason reads as a decision.

### Verify before you call it done

`npm run check:openapi` first: it fails, by name, on any route operation that is not in the
document. Then `npm run dev` and open http://localhost:4321/swagger to confirm the operation
renders, expands, and that its schemas resolve. Both `/swagger` and `/api/openapi.json` are gated by
`apiDocsEnabled` (`src/lib/api-docs.ts`): on in dev, off in production unless `API_DOCS_ENABLED`
is set. That flag is an `astro:env` field with `access: 'public'`, so it is **inlined at build
time**: a production build serves 404 there and no runtime env var changes it; to expose the
reference on staging, build with the flag set.

### Current coverage

**Every route operation is documented**, plus the external `/cosmos-api/{path}` gateway route.
Don't quote a count from here; quote the line `npm run check:openapi` prints
(`OpenAPI coverage: N/N route operations documented (2 explicitly excluded), M paths in the
document.`); a number frozen in this file was wrong within weeks. The two exclusions are
`/api/auth/{all}`, Better Auth's own handler, and `/api/nav-session`, the nav's read of who is
signed in (outside the API's envelope), each named with its reason in the `EXCLUDED` map of
`scripts/check-openapi-coverage.mjs`. Keep it that way: an endpoint is either documented or
listed in that map with a reason, never just missing.

### Known-good shape of the generated document

The spec validates against the OpenAPI 3.0 schema (checked with `@apidevtools/swagger-parser`)
and renders in Swagger UI. Two habits keep it that way:

- **Catch-all proxies** (`/api/admin/{path}`, `/api/kyc/{path}`, `/api/onramp/{path}`,
  `/api/offramp/{path}`) are registered once per verb, with the upstream payload documented
  as an open object: restating the Payments API's entities here would be a second copy to
  be wrong about.
- **Upstream shapes come from `src/lib/cosmos.ts`** (the TypeScript interfaces the client
  already declares) or from the Payments API's own spec in `docs/openapi.json`. Don't invent
  field names; both sources are in the repo.


## Wallet sign-in and account recovery live on the community server

The wallet's own sign-in (`/v1/wallet/auth/*`, the backup box), SEP-10 web auth, SEP-30 account
recovery and `/.well-known/stellar.toml` are served by the community server, not by this app:
it is the piece that runs as load-balanced replicas behind APISIX, and each recovery server is a
separate deployment of it with its own database and keys. Do not add routes for them here.

What this app still does for them:

- **Nothing on the request path.** The community server emails the sign-in code and mints the
  wallet's keys in APISIX itself, so no wallet request passes through this platform. The console
  legs it used to call here (`/api/wallet/console/*`) are deleted, and so are their secrets:
  `WALLET_AUTH_CONSOLE_SECRET` and `WALLET_RECOVERY_CONSOLE_SECRETS` no longer exist in
  `astro.config.mjs`. Do not bring them back.
- **The keys it provisioned before that** (`src/lib/wallet-provisioning.ts`): accounts this
  platform provisioned for the wallet still hold dashboard keys, and `src/pages/api/api-keys`
  rotates them with `WALLET_KEY_SCOPES` instead of minting more.
- **The wallet route, `<route>-wallet`** (`/v1/wallet/*`, priority 5): the main route's key-auth
  and plugins, with CORS `*` without credentials (`WALLET_CORS` in `src/lib/apisix-keyless.ts`),
  because wallet apps (the dashboard's Auth) sign their users in from their developers' own sites,
  which no origin list here can know; the community server checks each app call's `Origin` against
  that app's allowed origins itself. Its preflight allows `X-Cosmos-App` and `X-Wallet-Session`.
  `/v1/wallet-apps` (the registry) is not under it and keeps the listed CORS. Nothing under
  `/v1/wallet` may ever authenticate by cookie while this route admits every origin.
- **An app's networks** (`WALLET_APP_CHAINS` in `src/schemas/wallet-apps.ts`; product owner,
  2026-12-16: every network swaps reach, not four): an isolated app picks any network a payment
  settles on but Aleo (the community server's `WALLET_CHAINS`, each signed the way its own wallets
  sign a message, `docs/content/docs/auth/sign-in.mdx`), a shared app only `CHAINS`, since its
  users sign in with the Cosmos Pay Wallet (`walletAppChainsFor`, `chainsProblem`; the mock refuses
  the same). The form's Networks step lists them by name with a search, select all and clear; the
  tables cap the marks (`ChainChips max`).
- **The keyless APISIX routes** (`src/utils/apisix.ts`, synced at boot by
  `src/lib/apisix-route.ts`, upstreams re-pointed by `npm run sync:route`):
  - `<route>-oauth-callbacks`: the wallet sign-in's OAuth callback
    (`/v1/wallet/auth/oauth/callback/*`) plus the wallet apps' key sets
    (`/v1/wallet-apps/jwks/*`), with CORS from `COSMOS_API_CORS_ORIGINS`.
  - `<route>-public-key`: exactly `GET /v1/public-key` (and its preflight), CORS `*` without
    credentials (`PUBLIC_KEY_CORS`). Wallet apps' sign-in pages read it from their developers' own
    sites, as `docs/content/docs/auth/sign-in.mdx` says; on the callback route's list every
    developer's page failed at its first call. Priority 15, synced before the callback route.
  - `<route>-payment-links`: the public payment-link read (`/v1/payment-links/*`, GET/OPTIONS),
    made from payers' browsers by the hosted and the embedded checkout, so its CORS is `*`
    without credentials. No other keyless route lists that URI. Its preflight allows
    `X-Payer-Session` (the direct flow's sealed payer session, `PAYMENT_LINKS_CORS`) and
    `Accept-Language`, never an API key header.
  - `<route>-p2p-webhooks`: exactly `POST /v1/onramp/p2p/webhooks`, the P2P marketplace's order
    webhook (server to server, verified by the community server from the marketplace's signature
    over the raw body), which marks a charge in local money paid. No CORS; every other
    `/v1/onramp` route stays on the key-auth route. The old `<route>-pollar-callback` route is only ever
    DELETED at boot, never created.
  - `<route>-sep`: `/.well-known/stellar.toml`, `/v1/sep10/*`, `/v1/sep30/*`. It carries NO
    `cors` plugin, because the community server answers CORS itself for those prefixes and two
    `Access-Control-Allow-Origin` headers make a browser refuse the response, and it forwards
    `Authorization`, because there it is the SEP-10 / identity JWT.
  - `<route>-sep-recovery-{a,b}`: optional host-bound copies of the SEP route, one per recovery
    server, from `COSMOS_RECOVERY_{A,B}_HOST` + `_UPSTREAM` (both halves or neither).
- **Its old tables.** `wallet_backup` (encrypted seeds people restore from),
  `wallet_auth_handshake`, `wallet_login_code`, `recovery_account` and `recovery_auth_method` are
  RETIRED but kept: nothing here reads or writes them. Never drop them before
  `npm run export:wallet-data` (`scripts/export-wallet-data.mjs`) has been run and its output
  imported on the community server. `wallet_registration` is retired too (nothing writes it),
  but it is NOT in the export and it is still READ: `isWalletProvisionedUser` uses it to keep
  legacy wallet accounts on the rotate-only key path. Dropping it changes that behaviour, so it
  needs its own decision, not a ride along with the others.

## Talking to the Payments API

This app reaches the Payments API (the community server) server-to-server, not through APISIX
(`src/lib/cosmos.ts`), so it presents what the gateway would have: `X-Gateway-Secret` and the
consumer headers.

- **`COSMOS_API_URL` may list several replicas** (comma-separated) and `src/lib/cosmos.ts`
  round-robins across them, as APISIX does. Locally, run every replica it lists (the server's
  `npm run dev:local` starts `api` + `replica`) or point it at one: with one of two down, every
  other call answers 502 "Could not reach the Payments service", and the server log names the
  cause (`[cosmos] … failed: ECONNREFUSED`).
- **`COSMOS_GATEWAY_SECRET` must equal the server's `APISIX_GATEWAY_SECRET`.** The server always
  enforces it; empty or mismatched, every Payments API call answers 403. APISIX sets the same
  value on proxied requests (`src/utils/apisix.ts`).
- **`X-Cosmos-Internal` is a MAC, not a flag.** `src/lib/console-marker.ts` mints
  `v1.<unix seconds>.<hex HMAC-SHA256(COSMOS_GATEWAY_SECRET, label + ts)>` per request; the
  server accepts it for five minutes either side of its clock. It used to be the literal `1`,
  trusted only because APISIX strips the header from clients, which left it one forgotten strip from handing
  any API key the cross-tenant admin surface. APISIX still strips it, as defence in depth.
- **The format is one contract across two repositories.** `tests/unit/consoleMarker.test.ts`
  pins a test vector that the server's `src/admin/console-marker.spec.ts` pins too. Change the
  label, the format or the MAC on one side and both tests must change, or every admin screen
  answers 403.
- **`/api/admin/*` is decided HERE, by the signed-in account's role** (`adminProxy` in
  `src/lib/cosmos-proxy.ts`, the same check that gates assigning plans and roles). The server
  holds no admin credential of its own any more; it admits the call on the secret plus the
  marker and audits it under the role this app forwards. There is no admin secret to set.

## Build and deploy gotchas

- **Prisma 7.** The CLI's `DATABASE_URL` lives in `prisma.config.ts`, not in `schema.prisma`'s
  datasource. At runtime the client is built on `@prisma/adapter-pg` in `src/lib/prisma.ts`, fed
  from `astro:env`. The client is generated into `generated/prisma/` (git-ignored); import
  from there, never from `@prisma/client`.
- **`access: 'public'` env vars are inlined at build.** That covers every `PUBLIC_*` client var
  and the public server flags (`API_DOCS_ENABLED`, `ONBOARDING_ENABLED`, `PLANS_ENABLED`, …):
  changing them in `.env` takes a rebuild, not a restart. `PUBLIC_BETTER_AUTH_URL` must equal
  `BETTER_AUTH_URL` and be in `.env` with its production value BEFORE `npm run build`.
- **Bing Webmaster Tools verifies the three sites through `/BingSiteAuth.xml`** (`src/lib/seo/bing-site-auth.ts`,
  `src/pages/BingSiteAuth.xml.ts`): the account's user code in `BING_SITE_AUTH` (production `.env`, runtime read).
  Removing it unverifies them. The payments robots.txt allows the file.
- **IndexNow after a deploy.** Once: generate a key
  (`node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"`), set
  `INDEXNOW_KEY` in the production `.env` and restart so the process reloads it (it is read at
  runtime, no rebuild: `pm2 delete devplat; pm2 start ecosystem.config.cjs --only devplat`;
  check `https://<each domain>/<key>.txt` answers the key). Then, after every deploy that
  changes indexable pages, run `npm run indexnow` (dry run) and `npm run indexnow -- --submit`
  (on the VPS with `--sitemaps-from http://127.0.0.1:4321`).
- **Deploy with `npm ci && npm run build`, never `npm install`.** Dependencies are external to
  `dist/`, so a caret that resolves a new minor against an old build only fails when the server
  boots (`does not provide an export named …`, PM2 restart-looping). `npm run test:smoke` is
  the guard for that class. Rebuild after every install.
- **PM2: `devplat` (production, `scripts/start-prod.mjs`) and `devplat-dev` (`astro dev`) both
  bind port 4321** (`ecosystem.config.cjs`). Start one with `--only`, never both.
- **`docs/` is a separate Next.js + Fumadocs app** with its own `package.json` and lockfile. It
  is exported statically into `public/docs`, served at `/docs`. `scripts/ensure-docs.mjs`
  (predev, prestart, and `start-prod.mjs`) rebuilds it only when `public/docs` is missing or a
  docs source is newer than the last build. `scripts/build-docs.mjs` fails the build when the
  docs sitemap or any page's hreflang lists a URL that is not exported, is `noindex` (the English
  fallback copies under `/docs/{es,fr,de,pt}/`) or is not its own canonical
  (`node scripts/build-docs.mjs --check` runs only that against `docs/out`), and when a page links
  a slashless docs path or names a Markdown alternate the export lacks. **The docs publish the
  company's nodes as the portal builds them**: `docs/scripts/sync-portal-ui.mjs` copies
  `src/lib/seo/schema.ts` (with `plans.ts`, `payments/contact.ts`, `payments/urls.ts`), so every
  docs page with a graph defines the same Organization node as cosmospay.lat, and the docs home and
  the API reference the same WebAPI (`apiNode`) and SDK (`sdkNode`) nodes as the company home; the
  smoke test compares them byte for byte. Each docs page's Markdown is at its address with `.md`
  (`/docs/getting-started.md`, `/docs/index.md`, `/docs/es/embed.md`: written after the build by
  `docs/scripts/write-markdown-pages.mjs` from `/docs/llms.mdx/<page>/content.md`, which stays for
  the "Copy Markdown" button), named by the page's alternate link and by every entry of
  `/docs/llms.txt`. `Accept: text/markdown` is **not** negotiated on the docs: the Node server hands
  out the static export before the middleware runs, so a page always answers HTML there (that would
  take an nginx rule). More docs SEO details (headings, datePublished from git) are in
  `docs/README.md`. **Every exported docs page stays under 500 KB of HTML** (`build-docs.mjs`
  fails above it; the API reference pages were 0.8 to 1.9 MB): an API page gets only its own
  operations of the spec (`docs/src/lib/openapi-prune.ts`), and `docs/src/components/api/`
  replaces the parts of fumadocs-openapi's UI that wrote the most (a fork of its schema UI to
  re-check on upgrades, responses opened on demand, controls rendered after hydration). What stays
  in the server HTML and what to do over budget: `docs/README.md`, "API reference page size".
- **The docs publish only products that are live in production** (product owner, 2026-12-16).
  `LIVE_PRODUCTS` in `docs/src/lib/products.ts` lists the ones the Payments API does not serve
  there yet (protected payments, yield vaults, local payments, bank transfers: their routes
  answered 404 in production). While one is `false` its pages (every language) leave the
  sidebar, search, sitemap, llms files and export, its routes leave the published
  `/docs/openapi.json` and the API pages, and other pages lose what is wrapped in
  `<WhenLive product="...">` (`docs/src/lib/remark-live-products.ts`, ahead of the search index,
  the table of contents and the Markdown). Wrap a sentence, a table row's first cell or a whole
  section in it, in English and in the four translations, whenever a page mentions one of
  those products. Nothing is deleted: `docs/openapi.json` stays the whole spec (the portal's
  tests read it), and setting the product to `true` brings everything back.
- **Two OpenAPI documents, not one.** `docs/openapi.json` is the community server's Payments API
  spec, committed and checked by `npm run check:api-spec`. `/api/openapi.json` is THIS app's own
  API, generated from `src/schemas/**/openapi.ts` and checked by `npm run check:openapi`. The
  rule above about documenting endpoints is about the second.
