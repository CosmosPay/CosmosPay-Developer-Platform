// The docs site's view of the Payments API spec: the community server's openapi.json,
// with public-facing auth and tag headings, and NOTHING else changed.
//
// Pure, and shared by the two scripts that must agree on it: `generate-api.mjs` writes
// docs/openapi.json through it, and `scripts/check-api-spec.mjs` recomputes it from the
// server's current spec and fails when the committed copy differs. Two copies of this
// logic would be two ways for the docs to describe an API the server does not serve.
//
// What it does, and why each step is safe:
//   - tag definitions: headings and descriptions for every tag the operations use. A tag
//     used by the server and missing here THROWS: silently rendering it as an untitled
//     page is how the recovery and wallet-auth sections went undescribed.
//   - auth: the server documents the INTERNAL gateway handshake (`X-Gateway-Secret` +
//     `X-Consumer-Username`) that APISIX injects; external callers only ever send their
//     API key. That is replaced with one bearer scheme. SEP-30's own token (`sep-token`)
//     is NOT the gateway's and is kept.
//   - public routes keep `security: []`. An empty requirement list is a statement ("no
//     credentials"), not an absence; deleting it made every public route inherit the
//     API-key requirement, and the reference told readers to send a key the SEP-10 and
//     SEP-30 endpoints never read.

export const GATEWAY_DEFAULT = 'https://api.cosmospay.lat/cosmos-api';

// Tag order + human titles/descriptions. The source spec only references these names in
// operations; we supply the definitions so each tag page has a proper heading. `meta`, when set,
// is the page's meta description (110 to 155 characters, see generate-api.mjs); `description` is
// the intro under the title and may run longer or shorter than a search result shows.
export const TAGS = [
  {
    name: 'payment-intents',
    title: 'Payment Intents',
    description: 'Create, fetch, update, cancel and validate payment intents on Stellar (SEP-7), Solana (Solana Pay) and Monad (EIP-681).',
  },
  {
    name: 'Protected payments',
    title: 'Protected Payments',
    meta: 'Create and manage protected payments with the Cosmos Pay API: funds are held in a smart contract on Stellar until the order is delivered.',
    description:
      'Payments held until delivery. Create a protected payment, choose who confirms delivery and what ' +
      'happens at the deadline, then ship, approve, release or dispute it. The buyer pays USDC into a ' +
      'smart contract on Stellar, and the funds are released to your wallet on the terms you chose.',
  },
  {
    name: 'Protected payment links',
    title: 'Protected Payment Links',
    meta: 'The buyer side of a Cosmos Pay protected payment, without an API key: read it, fund it, confirm delivery, release or dispute it.',
    description:
      'The buyer side of a protected payment, called from the hosted checkout without an API key: read ' +
      'the payment, fund it from a Stellar wallet, confirm delivery, release it or open a dispute.',
  },
  {
    name: 'swaps',
    title: 'Swaps',
    description:
      'Quote, create, sign and submit same-chain swaps: Stellar path payments by default, ' +
      "Solana's and Monad's own markets with `chain`.",
  },
  {
    name: 'cross-chain-swaps',
    title: 'Cross-chain Swaps',
    description:
      'Swaps between every network Cosmos Pay works with: quote, get a deposit address made for ' +
      'the swap, pay it, and follow the swap to its outcome.',
  },
  {
    name: 'usdt0',
    title: 'USDT0 Transfers',
    meta: 'Send USDT0 from Stellar to 21 EVM networks over the USDT0 bridge with the Cosmos Pay API: quote, sign, submit and track each transfer.',
    description:
      'USDT0 out of Stellar over the USDT0 bridge: quote, build the Soroban transaction the holder signs, ' +
      'submit it and follow the message to its destination. Native USDT on Ethereum, USDT0 elsewhere; mainnet only.',
  },
  {
    name: 'cctp',
    title: 'USDC Transfers',
    meta: 'Send USDC from Stellar to native USDC on other networks over the USDC bridge with the Cosmos Pay API: quote, sign, submit and track each transfer.',
    description:
      'USDC out of Stellar over the USDC bridge: quote, build the Soroban transaction the holder signs, ' +
      'submit it and follow the transfer until native USDC is minted on the destination. Mainnet only.',
  },
  {
    name: 'zk-payments',
    title: 'Private Payments',
    meta: 'Create and read private payments on Stellar, whose amount stays hidden on-chain, with the Cosmos Pay API. They run on Stellar Testnet for now.',
    description:
      'Payments on Stellar whose amount stays hidden on-chain. Create a private payment, ' +
      'list and read them; the merchant receives the amount minus the private-payment commission ' +
      '(see https://cosmospay.lat/pricing).',
  },
  {
    name: 'zk-checkout',
    title: 'Private Checkout',
    meta: 'The endpoints a payer’s browser calls without a key to pay a Cosmos Pay private payment with two confidential transfers on Stellar.',
    description:
      'What the payer\'s browser reads and calls without a key: one private payment, the network\'s ' +
      'confidential-token setup, and the confirmation of the two confidential transfers that pay it.',
  },
  {
    name: 'liquidity-pools',
    title: 'Liquidity Pools',
    description: 'Deposit into and withdraw from Stellar AMM pools, and track your positions.',
  },
  {
    name: 'assets',
    title: 'Assets',
    description:
      'The asset registry: which (code, issuer) pairs exist per network and who issues them. ' +
      '`verified` is a claim about the issuer’s identity, not about quality.',
  },
  {
    name: 'checkout-sessions',
    title: 'Checkout Sessions',
    meta: 'Create a purchase paid to your wallet, offered to the buyer in every way you can be paid, and reported with one webhook.',
    description:
      'One purchase, paid every way you can be paid: create a checkout session for an amount, send ' +
      'the buyer to its hosted page, and get one webhook when it completes or expires. List, read and ' +
      'expire your sessions here; the buyer’s side is Checkout Pages.',
  },
  {
    name: 'payment-links',
    title: 'Payment Links',
    meta: 'Read one payment link as the payer sees it, without an API key: the amount, the address to pay and the live status behind the hosted checkout.',
    description:
      'The payer’s view of one payment link, served without a key to the hosted checkout ' +
      'on payments.cosmospay.lat. The link id is the capability: anyone holding it can read ' +
      'the amount, the address to pay and the live status, and nothing about the merchant. ' +
      'A charge in local money shown as a QR has its own page, Charges in Local Money.',
  },
  {
    name: 'checkout-pages',
    title: 'Checkout Pages',
    meta: 'Read one checkout session as its buyer sees it, without an API key, for the hosted checkout page.',
    description:
      'The buyer’s view of one checkout session, served without a key to the hosted checkout page. ' +
      'The session id is the capability: anyone holding it can read what is being paid and how, and ' +
      'nothing else about the merchant.',
  },
  {
    // Not a server tag: transformSpec moves the operations under /v1/payment-links/fiat/ here
    // (FIAT_CHARGES), so neither page passes the 500 KB HTML budget (scripts/build-docs.mjs): the
    // payment links page reached 571 KB with the cross-chain deposit routes and the direct
    // transfer routes on it.
    name: 'fiat-charges',
    title: 'Charges in Local Money',
    meta: 'Pay a Cosmos Pay charge in local money without an API key: read it, pay it by bank transfer or open the payment window.',
    description:
      'The payer’s side of a charge in local money shown as a QR, served without a key to its payer ' +
      'page on payments.cosmospay.lat. The charge id is the capability: anyone holding it can read ' +
      'the amount and how it can be paid, and nothing about the seller’s account.',
  },
  {
    name: 'public-key',
    title: 'Public Key',
    meta: 'The shared public API key that wallets without an account use. It is not a secret: it can only call routes that return no per-account data.',
    description:
      'The shared public API key, served without a key to wallets that have no account yet. ' +
      'Not a secret: what it may call is confined server-side to routes that return no ' +
      'per-consumer data.',
  },
  {
    name: 'plugins',
    title: 'Plugins',
    description:
      'Extensions served under a slug: list them, install one for your account, and call its ' +
      'queries and commands.',
  },
  {
    name: 'aliases',
    title: 'Aliases',
    description:
      'Payment handles: resolve a name to its addresses, and claim or manage one with a ' +
      'signature by each address it points at.',
  },
  {
    name: 'local-payments',
    title: 'Local Payments',
    meta: 'Local money in Latin America: verify an account holder once, then buy and sell stablecoins, pay local QR codes and receive to local bank accounts.',
    description:
      'Local money in Latin America through a regional payments partner. Verify the account holder ' +
      'once (country, tax id and identity document), then quote, buy and sell stablecoins, pay a ' +
      'merchant’s local QR code from a stablecoin, and open local bank accounts (CVU, PIX, CLABE, ' +
      'Bre-B) that receive in local money.',
  },
  {
    name: 'onramp',
    title: 'On-ramp',
    description: 'Fiat in: quotes, payins, virtual accounts, and the trustline for the asset delivered.',
  },
  {
    name: 'p2p-onramp',
    title: 'P2P On-ramp',
    description: 'Local money in through P2P sellers: the market, a firm quote, purchase sessions that open a hosted purchase delivered to the address you name, and charges in local money shown as a QR that the payer pays on a hosted page.',
  },
  {
    name: 'bank-transfers',
    title: 'Bank transfers',
    description:
      'Your account for charges paid by bank transfer: open it in your name, complete its ' +
      'verification on a hosted form, and once it is approved the payers of your charges in ' +
      'pesos transfer to its alias and CVU, and the money is converted to your token.',
  },
  {
    name: 'p2p-offramp',
    title: 'P2P Off-ramp',
    description: 'Local money out through P2P buyers: the market, a firm quote, and sale sessions that open a hosted sale the seller sends the stablecoin from.',
  },
  {
    name: 'offramp',
    title: 'Off-ramp',
    description: 'Fiat out: quotes, payout authorization, and payout tracking.',
  },
  {
    name: 'kyc',
    title: 'KYC',
    description: 'Receivers, their review and terms of service, and KYC documents.',
  },
  {
    // Not a server tag: transformSpec moves the KYC wallet, bank-account and rail operations here
    // (KYC_ACCOUNTS), so neither page passes the 500 KB HTML budget (scripts/build-docs.mjs). The
    // KYC page reached 512 KB once every schema carried a description (server v1.8.5).
    name: 'kyc-accounts',
    title: 'KYC wallets and bank accounts',
    description: "A receiver's blockchain wallets and fiat bank accounts, the bank rails and the fields each rail asks for.",
  },
  {
    // The server tags this one in words, unlike the rest; the name must match it. Its page is
    // /docs/api/yield-vaults/ (it was /docs/api/defindex/, which src/lib/hosts.ts redirects).
    name: 'Yield vaults',
    title: 'Yield Vaults',
    description:
      'Yield vaults on Stellar: discover vaults, read a balance, and build the unsigned ' +
      'deposit or withdrawal the account signs before it is submitted.',
  },
  {
    name: 'wallet-auth',
    title: 'Wallet Sign-in',
    meta: 'Sign in to the Cosmos Pay Wallet with Authentik, Google, GitHub or an emailed code. It proves who a person is and never touches a key.',
    description:
      'The Cosmos Pay Wallet’s own sign-in: Authentik (OpenID Connect), Google, GitHub or an ' +
      'emailed code. It proves who a person is and never touches a key; the seed backup it ' +
      'stores is sealed on the device under a password this service never sees.',
  },
  {
    name: 'wallet-apps',
    title: 'Wallet Apps',
    meta: 'Register apps that sign your own users in with Google, GitHub, X, Discord or an emailed code, each ending in a wallet only the user holds.',
    description:
      'Apps that sign your own users in with the wallet sign-in: register one, choose its domains and ' +
      'sign-in methods, list its users, and verify the identity tokens it issues against the key set.',
  },
  {
    name: 'recovery',
    title: 'Account Recovery (SEP-10 / SEP-30)',
    meta: 'SEP-10 web authentication and SEP-30 account recovery for the Cosmos Pay Wallet, split across two recovery servers that each hold half.',
    description:
      'Served by the two recovery deployments only. Standard SEP-10 web authentication and ' +
      'SEP-30 account recovery: each server holds half of what a recovery signature needs, ' +
      'and proves the person’s inbox on its own.',
  },
  {
    name: 'wallet-easy-recovery',
    title: 'Wallet Easy Recovery',
    description: 'Move a wallet between two devices through a five-minute mailbox this service cannot open.',
  },
  {
    name: 'explorer',
    title: 'Cosmos Explorer Account',
    description:
      'Read by the Cosmos Explorer’s server for the person signed in to it: their Cosmos Pay Wallet ' +
      'wallets and latest activity, with the explorer’s own access token instead of an API key.',
  },
  {
    name: 'webhooks',
    title: 'Webhooks',
    description: 'Register endpoints, manage them, and inspect delivery attempts for payment events.',
  },
  {
    name: 'products',
    title: 'Products',
    meta: 'Create, list, update and delete the products in your Cosmos Pay catalog with the Payments API, and attach them to the payments you take.',
    description: 'CRUD for your product catalog.',
  },
  {
    name: 'customers',
    title: 'Customers',
    meta: 'Create, list, update and delete customers with the Cosmos Pay API, keep their wallets on any chain and read their payment statistics.',
    description: 'CRUD for customers and their payment stats.',
  },
  {
    name: 'analytics',
    title: 'Analytics',
    meta: 'Read your Cosmos Pay account summary, balances per asset, activity series, API logs and webhook delivery logs with the Payments API.',
    description: 'Account summary, balances and operational logs.',
  },
  {
    name: 'activity',
    title: 'Client Activity',
    meta: 'Report what your own client did, such as crashes, cancelled signatures and timings, and read it back: the events the Cosmos Pay API never sees.',
    description:
      'Report what your own client did (errors, timings, transactions) and read it back. ' +
      'Unlike the API logs, which only ever see requests that reached this service, these are ' +
      'the events that happen entirely on a device: a crash, a cancelled signature, a screen ' +
      'that failed before any request left it.',
  },
  {
    name: 'health',
    title: 'Health',
    meta: 'Liveness and readiness probes for the Cosmos Pay Payments API: check that the service is up and ready before your integration sends requests.',
    description: 'Liveness and readiness probes.',
  },
];

const INTERNAL_SCHEMES = new Set(['gateway-secret', 'consumer']);
const INTERNAL_HEADERS = new Set(['x-gateway-secret', 'x-consumer-username']);
/** Schemes the server declares that are not the gateway's, and so survive. */
const KEPT_SCHEMES = new Set(['sep-token']);
const HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);
/** The KYC operations the docs show on their own page (the `kyc-accounts` tag above). */
const KYC_ACCOUNTS = /\/(?:wallets|bank-accounts)(?:\/|$)|^\/v1\/kyc\/(?:rails|bank-details)$/;
/** The payment-links operations the docs show on their own page (the `fiat-charges` tag above). */
const FIAT_CHARGES = /^\/v1\/payment-links\/fiat\//;

/** Every tag the operations use, in document order. */
export function tagsUsed(spec) {
  const used = new Set();
  for (const methods of Object.values(spec.paths || {})) {
    for (const [m, op] of Object.entries(methods)) {
      if (HTTP_METHODS.has(m) && Array.isArray(op?.tags)) op.tags.forEach((t) => used.add(t));
    }
  }
  return [...used];
}

/**
 * The docs spec for a server spec. Does not mutate its argument.
 *
 * @param {object} source the community server's openapi.json, parsed
 * @param {{ gateway?: string }} [options]
 */
export function transformSpec(source, options = {}) {
  const spec = structuredClone(source);

  const known = new Set(TAGS.map((t) => t.name));
  const unknown = tagsUsed(spec).filter((t) => !known.has(t));
  if (unknown.length) {
    throw new Error(
      `[transform-spec] the server uses tags the docs do not describe: ${unknown.join(', ')}. ` +
        'Add them to TAGS in docs/scripts/transform-spec.mjs.',
    );
  }
  spec.tags = TAGS.map((t) => ({ name: t.name, description: t.description }));
  for (const [route, methods] of Object.entries(spec.paths || {})) {
    if (!FIAT_CHARGES.test(route)) continue;
    for (const [m, op] of Object.entries(methods)) {
      if (HTTP_METHODS.has(m) && Array.isArray(op?.tags) && op.tags.includes('payment-links')) {
        op.tags = op.tags.map((t) => (t === 'payment-links' ? 'fiat-charges' : t));
      }
    }
  }
  for (const [route, methods] of Object.entries(spec.paths || {})) {
    if (!KYC_ACCOUNTS.test(route)) continue;
    for (const [m, op] of Object.entries(methods)) {
      if (HTTP_METHODS.has(m) && Array.isArray(op?.tags) && op.tags.includes('kyc')) {
        op.tags = op.tags.map((t) => (t === 'kyc' ? 'kyc-accounts' : t));
      }
    }
  }
  if (!Array.isArray(spec.servers) || spec.servers.length === 0 || spec.servers.every((s) => /localhost/.test(s.url))) {
    spec.servers = [{ url: options.gateway || GATEWAY_DEFAULT, description: 'Cosmos Pay API' }];
  }

  const kept = Object.fromEntries(
    Object.entries(spec.components?.securitySchemes || {}).filter(([name]) => KEPT_SCHEMES.has(name)),
  );
  spec.components = spec.components || {};
  spec.components.securitySchemes = {
    apiKey: {
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'API key',
      description: 'Your Cosmos Pay secret API key, sent as `Authorization: Bearer <apiKey>`.',
    },
    ...kept,
  };
  spec.security = [{ apiKey: [] }];

  // The server's `info.description` narrates the internal gateway handshake; drop any
  // sentence that mentions it and state the public auth instead.
  if (spec.info && typeof spec.info.description === 'string') {
    const sentences = spec.info.description
      .split(/(?<=\.)\s+/)
      .filter((s) => !/x-gateway-secret|x-consumer-username|apisix|gateway/i.test(s));
    spec.info.description = [
      ...sentences,
      'Authenticate every request with your secret API key in the `Authorization: Bearer <apiKey>` header.',
    ]
      .join(' ')
      .trim();
  }

  for (const methods of Object.values(spec.paths || {})) {
    for (const [m, op] of Object.entries(methods)) {
      if (!HTTP_METHODS.has(m) || !op || typeof op !== 'object') continue;
      if (Array.isArray(op.security)) {
        const wasPublic = op.security.length === 0;
        op.security = op.security.filter((s) => !Object.keys(s).some((k) => INTERNAL_SCHEMES.has(k)));
        // Emptied by the filter → it only named internal schemes → inherit the API key.
        // Empty to begin with → a public route; keep saying so.
        if (op.security.length === 0 && !wasPublic) delete op.security;
      }
      if (Array.isArray(op.parameters)) {
        op.parameters = op.parameters.filter(
          (p) => !(p && p.in === 'header' && INTERNAL_HEADERS.has(String(p.name).toLowerCase())),
        );
      }
    }
  }
  return spec;
}
