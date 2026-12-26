import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const docs = fileURLToPath(new URL('../../docs/', import.meta.url));
const load = (file: string) => import(pathToFileURL(path.join(docs, file)).href);
const { gateProducts, productIn } = await load('scripts/gate-products.mjs');
const { isHiddenPage } = await load('src/lib/products.ts');

const page = (...lines: string[]) => ['---', 'title: "Webhooks"', '---', '', ...lines, ''].join('\n');

test('a list item about a product is wrapped with its continuation lines', () => {
  assert.equal(
    gateProducts(page('- Swaps: `SWAP_CREATED`.', '- Protected payments:', '  `PROTECTED_PAYMENT_CREATED`.', '', 'After.')),
    page(
      '- Swaps: `SWAP_CREATED`.',
      '- <WhenLive product="protectedPayments">Protected payments:',
      '  `PROTECTED_PAYMENT_CREATED`.</WhenLive>',
      '',
      'After.',
    ),
  );
});

test('a nested item is wrapped by itself, and a fence after an item stays out of it', () => {
  assert.equal(
    gateProducts(page('- Managers:', '  - `swaps`', '  - `yieldVaults`', '  - `products`', '- defindex:', '  ```ts', '  client.defindex', '  ```')),
    page(
      '- Managers:',
      '  - `swaps`',
      '  - <WhenLive product="yieldVaults">`yieldVaults`</WhenLive>',
      '  - `products`',
      '- <WhenLive product="yieldVaults">defindex:</WhenLive>',
      '  ```ts',
      '  client.defindex',
      '  ```',
    ),
  );
});

test('a member section named after a product is wrapped whole, up to the next heading', () => {
  assert.equal(
    gateProducts(page('### defindex', '', '```ts', '### not a heading', '```', '', '### swaps', '', 'Swaps.')),
    page(
      '<WhenLive product="yieldVaults">',
      '',
      '### defindex',
      '',
      '```ts',
      '### not a heading',
      '```',
      '',
      '</WhenLive>',
      '',
      '### swaps',
      '',
      'Swaps.',
    ),
  );
});

test('code and a page about the product itself are left alone', () => {
  const code = page('```ts', '- defindex', '```');
  assert.equal(gateProducts(code), code);
  const own = '---\ntitle: "DefindexManager"\n---\n\n### DefindexManager\n';
  assert.equal(gateProducts(own), own);
});

test('no published SDK page mentions a hideable product outside <WhenLive>', () => {
  const content = path.join(docs, 'content/docs');
  const files = fs
    .readdirSync(path.join(content, 'sdk'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.mdx'))
    .map((file) => path.join('sdk', file));
  assert.ok(files.length > 50, `only ${files.length} SDK pages found`);
  const leaks = files
    .filter((file) => !isHiddenPage(file))
    .filter((file) => {
      const text = fs.readFileSync(path.join(content, file), 'utf8');
      return productIn(text.replace(/<WhenLive product="\w+">[\s\S]*?<\/WhenLive>/g, ''));
    });
  assert.deepEqual(leaks, []);
});
