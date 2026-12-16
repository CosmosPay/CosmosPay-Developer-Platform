/**
 * Products the docs describe that the Payments API does not serve in production yet: their
 * routes answer 404 there (checked 2026-12-16). A product set to `false` is left out of the
 * published docs, everywhere a reader or a crawler can find it:
 *
 * - its pages (`PRODUCT_PAGES`, every language) are dropped from the source, so the sidebar,
 *   the search, the sitemap, llms.txt and the export lose them (src/lib/source.ts);
 * - a `<WhenLive product="...">` block in any other page is removed, text and headings with it,
 *   and a card or a link to a dropped page goes too (src/lib/remark-live-products.ts);
 * - its routes (`PRODUCT_ROUTES`) are dropped from the published /docs/openapi.json, the API
 *   pages that share a tag with them and their Markdown (src/lib/openapi-markdown.ts).
 *
 * Nothing is deleted: the guides, the translations and the generated API pages stay in the
 * repository, and docs/openapi.json stays the server's whole spec (the portal's tests read it).
 * Set a product to `true` once it is on in production and every page and block comes back.
 * One word goes back by hand: "vaults" in the Guides section's description
 * (content/docs/guides/meta.json and its four translations in content-i18n). Until then the
 * portal's redirect from /docs/api/defindex (src/lib/hosts.ts) leads to a page that is not there.
 */
export const LIVE_PRODUCTS = {
  protectedPayments: false,
  yieldVaults: false,
  localPayments: false,
  bankTransfers: false,
} satisfies Record<string, boolean>;

export type Product = keyof typeof LIVE_PRODUCTS;

/** The pages each product owns, by their path under content/docs without the extension. */
const PRODUCT_PAGES: Record<Product, readonly string[]> = {
  protectedPayments: ['guides/protected-payments', 'api/protected-payments', 'api/protected-payment-links'],
  yieldVaults: ['guides/yield-vaults', 'api/yield-vaults', 'sdk/definitions/server/defindex-manager'],
  localPayments: ['guides/local-payments', 'api/local-payments'],
  bankTransfers: ['api/bank-transfers'],
};

/** The Payments API routes of each product. */
const PRODUCT_ROUTES: Record<Product, readonly RegExp[]> = {
  protectedPayments: [/^\/v1\/protected-payments(?:\/|$)/, /^\/v1\/protected-payment-links(?:\/|$)/],
  yieldVaults: [/^\/v1\/defindex(?:\/|$)/],
  localPayments: [/^\/v1\/local-payments(?:\/|$)/],
  bankTransfers: [/^\/v1\/onramp\/transfer(?:\/|$)/, /^\/v1\/payment-links\/fiat\/\{id\}\/transfers$/],
};

const LOCALE_SUFFIX = /\.(?:es|pt|fr|de)$/;

function isProduct(name: string): name is Product {
  return Object.hasOwn(LIVE_PRODUCTS, name);
}

/** Whether a product is on. An unknown name throws, so a typo in a page fails the build
 *  instead of hiding (or showing) a block for good. */
export function isLive(product: string): boolean {
  if (!isProduct(product)) {
    throw new Error(`[products] unknown product "${product}": use one of ${Object.keys(LIVE_PRODUCTS).join(', ')}`);
  }
  return LIVE_PRODUCTS[product];
}

const hiddenPages = new Set(
  (Object.keys(PRODUCT_PAGES) as Product[]).filter((p) => !LIVE_PRODUCTS[p]).flatMap((p) => PRODUCT_PAGES[p]),
);

const hiddenRoutes = (Object.keys(PRODUCT_ROUTES) as Product[])
  .filter((p) => !LIVE_PRODUCTS[p])
  .flatMap((p) => PRODUCT_ROUTES[p]);

/** Whether a content file is a page of a product that is off: `guides/yield-vaults.mdx`,
 *  `guides/yield-vaults.es.mdx` and `guides/yield-vaults` all are. */
export function isHiddenPage(file: string): boolean {
  const page = file
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.mdx?$/, '')
    .replace(LOCALE_SUFFIX, '');
  return hiddenPages.has(page);
}

/** Whether a link inside the docs leads to a page of a product that is off. Takes the docs' own
 *  links (`/guides/yield-vaults`, `/es/guides/yield-vaults/#x`) and the exported addresses
 *  (`/docs/guides/yield-vaults/`); anything else (another site, an anchor) is not. */
export function isHiddenHref(href: string): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  const path = href
    .replace(/[?#].*$/, '')
    .replace(/^\/docs(?=\/|$)/, '')
    .replace(/^\/(?:es|pt|fr|de)(?=\/|$)/, '')
    .replace(/\.md$/, '')
    .replace(/\/+$/, '');
  return path !== '' && isHiddenPage(path);
}

/** Whether a Payments API path belongs to a product that is off. */
export function isHiddenRoute(path: string): boolean {
  return hiddenRoutes.some((route) => route.test(path));
}
