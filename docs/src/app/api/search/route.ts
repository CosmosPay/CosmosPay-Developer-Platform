import { source, type DocsPage } from '@/lib/source';
import { createFromSource } from 'fumadocs-core/search/server';
import type { StructuredData } from 'fumadocs-core/mdx-plugins';
import { hiddenOperationAnchors } from '@/lib/openapi-markdown';

export const revalidate = false;

/** A page's search entry. Fumadocs' own, except that an API page drops the operations of
 *  products that are not live (lib/products.ts), as the page does. */
async function buildIndex(page: DocsPage) {
  const data = page.data as { structuredData?: StructuredData | (() => Promise<StructuredData>) };
  const full = typeof data.structuredData === 'function' ? await data.structuredData() : data.structuredData;
  if (!full) throw new Error(`[search] ${page.url} has no structured data`);
  const hidden = hiddenOperationAnchors();
  const structuredData: StructuredData = {
    ...full,
    headings: full.headings.filter((h) => !hidden.has(h.id)),
    contents: full.contents.filter((c) => !c.heading || !hidden.has(c.heading)),
  };
  return {
    title: page.data.title,
    description: page.data.description,
    url: page.url,
    id: page.locale ? `${page.locale}:${page.url}` : page.url,
    structuredData,
  };
}

export const { staticGET: GET } = createFromSource(source, {
  // https://docs.orama.com/docs/orama-js/supported-languages
  language: 'english',
  buildIndex,
});
