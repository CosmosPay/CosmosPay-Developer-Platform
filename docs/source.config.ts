import { defineConfig } from 'fumadocs-mdx/config';
import { remarkLiveProducts } from '@/lib/remark-live-products';

// Global MDX options only. The docs collection is defined where it is used, with the macro API
// of fumadocs-mdx 16 (`defineDocs` from 'fumadocs-mdx/macro' in src/lib/source.ts).
export default defineConfig({
  mdxOptions: {
    // Ahead of Fumadocs' structure plugin (search), its table of contents and the processed
    // Markdown (llms), so what a product that is not live holds reaches none of them.
    remarkPlugins: [remarkLiveProducts],
  },
});
