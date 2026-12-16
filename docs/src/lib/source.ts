import { defineDocs } from 'fumadocs-mdx/macro';
import { loader, type LoaderPlugin } from 'fumadocs-core/source';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { openapi } from '@/lib/openapi';
import { isHiddenPage } from '@/lib/products';
import { docsContentRoute, docsImageRoute, docsOrigin, docsRoute } from '@/lib/shared';
import { DEFAULT_DOCS_LANGUAGE, DOCS_LANGUAGES, type DocsLanguage, i18n, isDocsLanguage } from '@/lib/i18n-config';

// The pages under content/docs. Their content (body, toc) loads when a page renders:
// `await page.data.load()`; the frontmatter is there before it.
const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    // metaDescription: the search-result description, for a page whose `description` (the intro
    // under its title) runs longer or shorter than a result shows; src/lib/seo.ts prefers it. It
    // has description's own type: an optional string.
    schema: pageSchema.extend({ metaDescription: pageSchema.shape.description }),
  },
  meta: {
    schema: metaSchema,
  },
});

/** Drops the pages of products that are not live in production (lib/products.ts), in every
 *  language, before the page tree, the search and the export see them. */
function liveProductsOnly(): LoaderPlugin {
  return {
    name: 'cosmos:live-products',
    transformStorage({ storage }) {
      for (const file of storage.getFiles()) {
        if (isHiddenPage(file)) storage.delete(file);
      }
    },
  };
}

// See https://fumadocs.dev/docs/headless/source-api for more info
export const source = loader(docs.toFumadocsSource(), {
  baseUrl: docsRoute,
  // URL-based localization: en stays at the root, other locales under /<lang>/ (see
  // lib/i18n-config.ts). Pages without a translation fall back to English.
  i18n,
  // Adds HTTP method badges to API pages in the sidebar (reads the `_openapi` frontmatter
  // that scripts/generate-api.mjs bakes into each generated tag page).
  plugins: [openapi.loaderPlugin(), liveProductsOnly()],
});

export type DocsPage = (typeof source)['$inferPage'];

/**
 * Whether a page is written in the language it is listed under. With `fallbackLanguage`, every
 * locale also lists the English pages it has no translation for (so the localized sidebar is
 * complete); those copies point at the English file. They stay browsable but are not
 * translations: they are noindex, canonical to the English URL, and left out of hreflang,
 * the sitemap and the llms files.
 */
export function isTranslation(page: DocsPage): boolean {
  if (!page.locale || page.locale === DEFAULT_DOCS_LANGUAGE) return true;
  const original = source.getPage(page.slugs, DEFAULT_DOCS_LANGUAGE);
  if (!original) return true;
  if (page.absolutePath && original.absolutePath) return page.absolutePath !== original.absolutePath;
  return page.data !== original.data;
}

/** The language a page's content is written in: its own, or English for a fallback copy. */
export function contentLanguage(page: DocsPage): DocsLanguage {
  return isTranslation(page) && isDocsLanguage(page.locale) ? page.locale : DEFAULT_DOCS_LANGUAGE;
}

/** The languages a page is written in, English first: the page and its real translations. */
export function pageLanguages(slugs: string[]): DocsLanguage[] {
  return DOCS_LANGUAGES.filter((lang) => {
    const page = source.getPage(slugs, lang);
    return Boolean(page && isTranslation(page));
  });
}

/** The path the export serves a page at in a language, without the /docs basePath. Trailing
 *  slash, as `trailingSlash: true` writes every page as <route>/index.html. */
export function docsPath(slugs: string[], lang: DocsLanguage = DEFAULT_DOCS_LANGUAGE): string {
  const segments = lang === DEFAULT_DOCS_LANGUAGE ? slugs : [lang, ...slugs];
  return segments.length ? `/${segments.join('/')}/` : '/';
}

/** The absolute URL of a page in a language (https://dev.cosmospay.lat/docs/es/x/). */
export function docsUrl(slugs: string[], lang: DocsLanguage = DEFAULT_DOCS_LANGUAGE): string {
  return `${docsOrigin}${docsPath(slugs, lang)}`;
}

/** The one URL a page's content is canonical at: its own, or the English page's for a copy. */
export function canonicalUrl(page: DocsPage): string {
  return docsUrl(page.slugs, contentLanguage(page));
}

export function getPageImage(page: DocsPage) {
  const segments = [...page.slugs, 'image.png'];

  return {
    segments,
    url: `${docsImageRoute}/${segments.join('/')}`,
  };
}

/** The absolute address of a page's Markdown, as the company site and the gateway name theirs:
 *  the page's own path with `.md` (https://dev.cosmospay.lat/docs/getting-started.md,
 *  /docs/es/embed.md), the root's `index.md` (/docs/index.md, /docs/es/index.md). A translation has
 *  its own; an English fallback copy points at the English page's. The export writes these files
 *  after the build from the llms.mdx route's (scripts/write-markdown-pages.mjs); the page's
 *  `<link rel="alternate" type="text/markdown">` and llms.txt name them. */
export function markdownPageUrl(page: DocsPage): string {
  const lang = contentLanguage(page);
  const prefix = lang === DEFAULT_DOCS_LANGUAGE ? '' : `/${lang}`;
  return `${docsOrigin}${prefix}/${page.slugs.length ? `${page.slugs.join('/')}.md` : 'index.md'}`;
}

/** The page's Markdown as the llms.mdx route exports it (`/docs/llms.mdx/[<lang>/]<slug>/content.md`),
 *  which the "Copy Markdown" button fetches (it works under `next dev` too, where the `.md` files
 *  above are not written). A translation has its own; an English fallback copy points at the
 *  English page's. */
export function getPageMarkdownUrl(page: DocsPage) {
  const lang = contentLanguage(page);
  const segments = [...(lang === DEFAULT_DOCS_LANGUAGE ? [] : [lang]), ...page.slugs, 'content.md'];

  return {
    segments,
    url: `${docsContentRoute}/${segments.join('/')}`,
  };
}
