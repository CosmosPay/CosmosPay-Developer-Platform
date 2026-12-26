// Wraps what the generated SDK pages say about a product the docs may be hiding
// (src/lib/products.ts) in `<WhenLive product="...">`, as the authored pages do by hand. The
// generated ones are rewritten from the SDK repo, which knows nothing of that, so a wrapper
// typed into them would be lost on the next run.
//
// Two shapes hold every mention: a member's `###` section, when its heading names the product,
// and a list item (a nested one by itself, never with its parent). A page about the product itself is left alone: products.ts drops it whole.
const MENTIONS = [
  { product: 'protectedPayments', pattern: /PROTECTED_PAYMENT_|protected[ -]?payment/i },
  { product: 'yieldVaults', pattern: /defindex|yield[ -]?vault/i },
];

/** The hideable product a text names, if any. */
export const productIn = (text) => MENTIONS.find(({ pattern }) => pattern.test(text))?.product;

const isFence = (line) => /^\s*```/.test(line);
const isItem = (line) => /^\s*(?:[-*+]|\d+\.)\s/.test(line);
/** An indented line that is still the text of the list item above it. */
const continuesItem = (line) => /^\s+\S/.test(line) && !isItem(line) && !isFence(line);

/** The index after the last line of the section that starts at `start` (a `###` heading). */
function sectionEnd(lines, start) {
  let fenced = false;
  for (let i = start + 1; i < lines.length; i++) {
    if (isFence(lines[i])) fenced = !fenced;
    else if (!fenced && /^#{1,3}\s/.test(lines[i])) return i;
  }
  return lines.length;
}

export function gateProducts(md) {
  const title = /^---\ntitle: (.*)/.exec(md)?.[1] ?? '';
  if (productIn(title)) return md;
  const lines = md.split('\n');
  const out = [];
  let fenced = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isFence(line)) fenced = !fenced;
    if (!fenced && /^###\s/.test(line) && productIn(line)) {
      const end = sectionEnd(lines, i);
      const section = lines.slice(i, end).join('\n').trimEnd();
      out.push(`<WhenLive product="${productIn(line)}">`, '', section, '', '</WhenLive>', '');
      i = end;
      continue;
    }
    const marker = fenced ? null : /^\s*- /.exec(line)?.[0];
    if (marker) {
      // The item's own text: a nested item or a fence after it is not part of it, and could not
      // sit inside an inline element.
      let end = i + 1;
      while (end < lines.length && continuesItem(lines[end])) end++;
      const item = lines.slice(i, end).join('\n');
      const product = productIn(item);
      out.push(product ? `${marker}<WhenLive product="${product}">${item.slice(marker.length)}</WhenLive>` : item);
      i = end;
      continue;
    }
    out.push(line);
    i++;
  }
  return out.join('\n');
}
