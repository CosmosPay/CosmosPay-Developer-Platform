import { replaceSource } from 'fumadocs-core/mdx-plugins/stringifier';
import { isHiddenHref, isLive } from '@/lib/products';

// Takes out of every page what belongs to a product that is not live in production
// (src/lib/products.ts), before Fumadocs reads the page for its search index, its table of
// contents and its Markdown (source.config.ts puts this plugin ahead of those):
//
// - `<WhenLive product="yieldVaults">...</WhenLive>`, as a block or inside a sentence or a table
//   cell: removed while the product is off, replaced by what it holds once it is on;
// - a `<Card>` whose `href` is a page of a product that is off: removed;
// - a link to such a page: replaced by its text;
// - a paragraph, a list item or a table cell left with nothing by the above: removed, and a
//   table row that loses a cell with it, so a row or a bullet can be hidden by wrapping its
//   first cell or its text: `| <WhenLive product="bankTransfers">`409 account_exists`</WhenLive> | ... |`.
//
// The page is the tree. Fumadocs writes the search records and the Markdown (llms, `.md`) from
// the authored source instead, so every change is also made there with `replaceSource()`.

interface MdxAttribute {
  type: string;
  name?: string;
  value?: unknown;
}

interface Point {
  line: number;
  column: number;
  offset?: number;
}

interface MdNode {
  type: string;
  name?: string | null;
  url?: string;
  value?: unknown;
  attributes?: MdxAttribute[];
  children?: MdNode[];
  position?: { start: Point; end: Point };
}

type SourceFile = Parameters<typeof replaceSource>[0];
type SourceNode = Parameters<typeof replaceSource>[1];

const JSX_TYPES = new Set(['mdxJsxFlowElement', 'mdxJsxTextElement']);
/** Containers that go when what they held was all taken out. */
const EMPTIED_GO = new Set(['paragraph', 'list', 'listItem', 'tableCell']);

function isBlank(node: MdNode): boolean {
  return node.type === 'text' && !String(node.value ?? '').trim();
}

function attribute(node: MdNode, name: string): string | undefined {
  const found = node.attributes?.find((a) => a.type === 'mdxJsxAttribute' && a.name === name);
  return typeof found?.value === 'string' ? found.value : undefined;
}

function drop(file: SourceFile, node: MdNode): MdNode[] {
  replaceSource(file, node as SourceNode, '');
  return [];
}

/** Takes a stretch of the source out of the search records and the Markdown. */
function dropSource(file: SourceFile, start: Point, end: Point) {
  const span: MdNode = { type: 'text', value: '', position: { start, end } };
  replaceSource(file, span as SourceNode, '');
}

/**
 * The node's children in its place, in the tree and in the source. In the source only its
 * opening and closing markup go (`<WhenLive ...>` and `</WhenLive>`, a link's `[` and `](...)`):
 * Fumadocs writes a table cell or a paragraph from its first child to its last, so an edit of
 * the whole node, which reaches past its last child, would be left out and its markup kept.
 */
function unwrap(file: SourceFile, node: MdNode): MdNode[] {
  const original = node.children ?? [];
  const first = original.find((child) => child.position);
  const last = original.findLast((child) => child.position);
  const children = transformChildren(file, original);
  if (!node.position || !first?.position || !last?.position) {
    replaceSource(file, node as SourceNode, (s) => s.inner(node as SourceNode));
    return children;
  }
  dropSource(file, node.position.start, first.position.start);
  dropSource(file, last.position.end, node.position.end);
  return children;
}

/** What a node becomes: itself, the nodes it holds, or nothing. */
function transform(file: SourceFile, node: MdNode): MdNode[] {
  if (JSX_TYPES.has(node.type) && node.name === 'WhenLive') {
    const product = attribute(node, 'product');
    if (!product) throw new Error('[remark-live-products] <WhenLive> needs a product="..." attribute');
    return isLive(product) ? unwrap(file, node) : drop(file, node);
  }
  if (JSX_TYPES.has(node.type) && node.name === 'Card') {
    const href = attribute(node, 'href');
    if (href && isHiddenHref(href)) return drop(file, node);
  }
  if (node.type === 'link' && node.url && isHiddenHref(node.url)) return unwrap(file, node);
  if (!node.children) return [node];

  const before = node.children.length;
  const children = transformChildren(file, node.children);
  if (EMPTIED_GO.has(node.type) && before > 0 && children.every(isBlank)) return drop(file, node);
  if (node.type === 'tableRow' && children.length < before) return drop(file, node);
  if (node.type === 'table' && children.length < before) {
    // A dropped row leaves its line empty in the source, and a blank line ends a table.
    replaceSource(file, node as SourceNode, (s) =>
      s
        .inner(node as SourceNode)
        .split('\n')
        .filter((line) => line.trim())
        .join('\n'),
    );
  }
  node.children = children;
  return [node];
}

function transformChildren(file: SourceFile, children: MdNode[]): MdNode[] {
  return children.flatMap((child) => transform(file, child));
}

export function remarkLiveProducts() {
  return (tree: MdNode, file: SourceFile) => {
    tree.children = transformChildren(file, tree.children ?? []);
  };
}
