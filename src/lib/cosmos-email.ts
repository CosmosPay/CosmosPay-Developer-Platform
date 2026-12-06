/**
 * Cosmos email design kit: the layout and blocks every Cosmos email is built from.
 *
 * One file, no dependencies and no copy of its own: every word comes from the caller, already in
 * the reader's language. The same file is copied into each service that sends mail (Community
 * Server, Developer Platform, Explorer). Its preview gallery lives in the cosmos-email-design
 * project: change the design there, check it in the gallery, then copy the file again.
 *
 * Every block is table-based with inline styles, so it renders the same in Gmail, Outlook (desktop
 * and web), Apple Mail and the phone apps. Classes (`c-*`) only exist for dark mode and the phone
 * layout, which the <style> block in `emailLayout` applies where the client supports it.
 */

/** Where the logo, the astronauts and the fonts are served from (the Developer Platform's public/). */
export const EMAIL_ASSETS = 'https://cosmospay.lat/brand/email/';

const LIGHT = {
  canvas: '#f4f4f6',
  card: '#ffffff',
  ink: '#13131a',
  body: '#3f3f4a',
  muted: '#6a6a75',
  line: '#e6e6ea',
  soft: '#f4f4f6',
  link: '#2346f4',
  ok: '#1f7a4d',
  okSoft: '#e7f3ec',
} as const;

/** Applied by clients that honour prefers-color-scheme (Apple Mail, iOS, Outlook.com, Thunderbird). */
const DARK = {
  canvas: '#0b0b0f',
  card: '#16161c',
  ink: '#f4f4f6',
  body: '#c8c8d0',
  muted: '#9b9ba6',
  line: '#2b2b35',
  soft: '#1f1f27',
  link: '#9db0ff',
  ok: '#7ee0a8',
  okSoft: '#12301f',
} as const;

const FONT = "'Open Sauce One','Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
const BASE = `font-family:${FONT};`;

/** The content column. 560 px keeps a 40 px padded card readable on a desktop client. */
const WIDTH = 560;

export interface EmailImage {
  src: string;
  width: number;
  height: number;
}

/** The two astronauts friendly emails carry beside their heading. Never on security emails. */
export const ASTRONAUT_PHONE = { name: 'astro-phone.png', width: 132, height: 131 } as const;
export const ASTRONAUT_STANDING = { name: 'astro-standing.png', width: 52, height: 136 } as const;

/** An image from the asset folder, ready for `emailHero`. */
export function emailImage(
  image: { name: string; width: number; height: number },
  assets: string = EMAIL_ASSETS,
): EmailImage {
  return { src: joinUrl(assets, image.name), width: image.width, height: image.height };
}

function joinUrl(base: string, name: string): string {
  return `${base.endsWith('/') ? base : `${base}/`}${name}`;
}

export function escapeHtml(s: string): string {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

/** Escapes, then turns **text** into emphasised ink text. The only markup copy may carry. */
export function rich(s: string): string {
  return escapeHtml(s).replace(
    /\*\*(.+?)\*\*/g,
    `<strong class="c-ink" style="color:${LIGHT.ink};font-weight:600;">$1</strong>`,
  );
}

export function eyebrow(text: string): string {
  return `<p class="c-muted" style="${BASE}margin:0 0 14px;font-size:12px;line-height:16px;letter-spacing:.08em;text-transform:uppercase;color:${LIGHT.muted};">${escapeHtml(text)}</p>`;
}

export function heading(text: string): string {
  return `<h1 class="c-ink h1" style="${BASE}margin:0 0 14px;font-size:32px;line-height:38px;font-weight:300;letter-spacing:-.02em;color:${LIGHT.ink};">${escapeHtml(text)}</h1>`;
}

export function subheading(text: string): string {
  return `<h2 class="c-ink" style="${BASE}margin:0 0 6px;font-size:19px;line-height:26px;font-weight:400;letter-spacing:-.01em;color:${LIGHT.ink};">${escapeHtml(text)}</h2>`;
}

/** Body text. `**bold**` is the only markup it reads. */
export function paragraph(text: string, gap = 18): string {
  return `<p class="c-body" style="${BASE}margin:0 0 ${gap}px;font-size:16px;line-height:26px;color:${LIGHT.body};">${rich(text)}</p>`;
}

export function fine(text: string, gap = 0): string {
  return `<p class="c-muted" style="${BASE}margin:0 0 ${gap}px;font-size:13px;line-height:20px;color:${LIGHT.muted};">${rich(text)}</p>`;
}

export function spacer(height: number): string {
  return `<div style="height:${height}px;line-height:${height}px;font-size:1px;">&nbsp;</div>`;
}

/** A one-time code. Letter-spaced, not space-separated, so a copy gives the bare digits. */
export function codeBox(value: string, caption: string): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 12px;">` +
    `<tr><td class="c-soft" align="center" bgcolor="${LIGHT.soft}" style="background:${LIGHT.soft};border:1px solid ${LIGHT.line};border-radius:16px;padding:24px 12px;">` +
    `<div class="c-ink code" style="font-family:${MONO};font-size:40px;line-height:48px;letter-spacing:12px;padding-left:12px;color:${LIGHT.ink};">${escapeHtml(value)}</div>` +
    `</td></tr></table>` +
    fine(caption, 22)
  );
}

/** A long secret (a recovery token): monospace, wrapped anywhere, easy to select whole. */
export function tokenBox(value: string, caption: string): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 12px;">` +
    `<tr><td class="c-soft" bgcolor="${LIGHT.soft}" style="background:${LIGHT.soft};border:1px solid ${LIGHT.line};border-radius:16px;padding:18px 20px;">` +
    `<div class="c-ink" style="font-family:${MONO};font-size:14px;line-height:22px;word-break:break-all;color:${LIGHT.ink};">${escapeHtml(value)}</div>` +
    `</td></tr></table>` +
    fine(caption, 22)
  );
}

/** The main action: a black pill like the site's, white on dark mode, with a VML shape for Outlook. */
export function button(label: string, href: string, variant: 'primary' | 'secondary' = 'primary'): string {
  const primary = variant === 'primary';
  const bg = primary ? LIGHT.ink : LIGHT.card;
  const fg = primary ? '#ffffff' : LIGHT.ink;
  const border = primary ? LIGHT.ink : LIGHT.line;
  const cls = primary ? 'c-btn' : 'c-btn2';
  const width = Math.max(150, label.length * 9 + 64);
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;"><tr><td>` +
    `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${escapeHtml(href)}" style="height:48px;v-text-anchor:middle;width:${width}px;" arcsize="50%" strokecolor="${border}" fillcolor="${bg}"><center style="color:${fg};font-family:Arial,sans-serif;font-size:15px;">${escapeHtml(label)}</center></v:roundrect><![endif]-->` +
    `<!--[if !mso]><!-->` +
    `<a href="${escapeHtml(href)}" class="${cls}" style="${BASE}display:inline-block;background:${bg};border:1px solid ${border};border-radius:999px;padding:13px 26px;font-size:15px;line-height:20px;color:${fg};text-decoration:none;">${escapeHtml(label)}&nbsp;&nbsp;&rarr;</a>` +
    `<!--<![endif]-->` +
    `</td></tr></table>`
  );
}

/** "Button not working?" plus the raw link, for clients that strip buttons. */
export function linkFallback(href: string, label: string): string {
  return (
    fine(label, 4) +
    `<p style="margin:0 0 4px;font-family:${MONO};font-size:12px;line-height:18px;word-break:break-all;"><a href="${escapeHtml(href)}" class="c-link" style="color:${LIGHT.link};text-decoration:none;">${escapeHtml(href)}</a></p>`
  );
}

/** A quiet box for the "didn't ask for this?" line every security email carries. */
export function notice(title: string, text: string): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 0;">` +
    `<tr><td class="c-soft" bgcolor="${LIGHT.soft}" style="background:${LIGHT.soft};border:1px solid ${LIGHT.line};border-radius:16px;padding:16px 18px;">` +
    `<p class="c-ink" style="${BASE}margin:0 0 4px;font-size:14px;line-height:20px;color:${LIGHT.ink};">${escapeHtml(title)}</p>` +
    `<p class="c-body" style="${BASE}margin:0;font-size:14px;line-height:21px;color:${LIGHT.body};">${rich(text)}</p>` +
    `</td></tr></table>`
  );
}

export interface DetailRow {
  label: string;
  value: string;
  href?: string;
  mono?: boolean;
}

/** Label / value rows between hairlines (a receipt, a form submission). */
export function details(rows: DetailRow[]): string {
  const cells = rows
    .map((r, i) => {
      const last = i === rows.length - 1;
      const edge = `border-top:1px solid ${LIGHT.line};${last ? `border-bottom:1px solid ${LIGHT.line};` : ''}`;
      const valueFont = r.mono ? `font-family:${MONO};font-size:13px;` : `${BASE}font-size:14px;`;
      const value = r.href
        ? `<a href="${escapeHtml(r.href)}" class="c-link" style="color:${LIGHT.link};text-decoration:none;">${escapeHtml(r.value)}</a>`
        : escapeHtml(r.value);
      return (
        `<tr>` +
        `<td class="c-line c-muted" valign="top" style="${BASE}${edge}padding:12px 12px 12px 0;width:38%;font-size:14px;line-height:20px;color:${LIGHT.muted};">${escapeHtml(r.label)}</td>` +
        `<td class="c-line c-ink" valign="top" align="right" style="${valueFont}${edge}padding:12px 0;line-height:20px;color:${LIGHT.ink};word-break:break-all;">${value}</td>` +
        `</tr>`
      );
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 24px;">${cells}</table>`;
}

/** The big figure of a receipt, with an optional line under it. */
export function amount(value: string, unit: string, caption = ''): string {
  return (
    `<p class="c-ink" style="${BASE}margin:0 0 ${caption ? 0 : 20}px;font-size:46px;line-height:54px;font-weight:300;letter-spacing:-.02em;color:${LIGHT.ink};">${escapeHtml(value)}<span class="c-muted" style="font-size:22px;letter-spacing:0;color:${LIGHT.muted};">&nbsp;${escapeHtml(unit)}</span></p>` +
    (caption ? fine(caption, 20) : '')
  );
}

export function statusPill(text: string): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr>` +
    `<td class="c-ok" bgcolor="${LIGHT.okSoft}" style="${BASE}background:${LIGHT.okSoft};border-radius:999px;padding:6px 12px 6px 10px;font-size:13px;line-height:16px;color:${LIGHT.ok};">&#9679;&nbsp;${escapeHtml(text)}</td>` +
    `</tr></table>`
  );
}

/** Heading block with an astronaut beside it on desktop; the drawing is dropped on phones. */
export function hero(content: string, image: EmailImage): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
    `<td class="stack" valign="bottom" style="padding-right:20px;">${content}</td>` +
    `<td class="hide-sm" width="${image.width}" valign="bottom" align="right" style="padding-bottom:18px;"><img src="${escapeHtml(image.src)}" width="${image.width}" height="${image.height}" alt="" style="display:block;border:0;"></td>` +
    `</tr></table>`
  );
}

export interface Step {
  /** One character drawn in the circle (A, B, 1, 2). */
  mark: string;
  title: string;
  caption: string;
  active: boolean;
}

/** Two side-by-side steps, the active one outlined (the two recovery servers). */
export function steps(items: [Step, Step]): string {
  const cell = (s: Step) => {
    const circle = s.active
      ? `<td width="28" valign="middle" style="width:28px;"><div class="c-dotfill" style="${BASE}width:28px;height:28px;border-radius:14px;background:${LIGHT.ink};color:#ffffff;font-size:13px;line-height:28px;text-align:center;">${escapeHtml(s.mark)}</div></td>`
      : `<td width="28" valign="middle" style="width:28px;"><div class="c-line c-muted" style="${BASE}width:26px;height:26px;border-radius:14px;border:1px solid ${LIGHT.line};color:${LIGHT.muted};font-size:13px;line-height:26px;text-align:center;">${escapeHtml(s.mark)}</div></td>`;
    return (
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="${s.active ? 'c-card' : 'c-soft'} step-pad" style="border:1px solid ${s.active ? LIGHT.ink : LIGHT.line};border-radius:16px;padding:14px 16px;background:${s.active ? LIGHT.card : LIGHT.soft};">` +
      `<table role="presentation" cellpadding="0" cellspacing="0"><tr>${circle}` +
      `<td class="step-gap" style="padding-left:12px;"><p class="${s.active ? 'c-ink' : 'c-muted'}" style="${BASE}margin:0;font-size:14px;line-height:18px;color:${s.active ? LIGHT.ink : LIGHT.muted};">${escapeHtml(s.title)}</p>` +
      `<p class="c-muted" style="${BASE}margin:0;font-size:12px;line-height:16px;color:${LIGHT.muted};">${escapeHtml(s.caption)}</p></td>` +
      `</tr></table></td></tr></table>`
    );
  };
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:2px 0 22px;"><tr>` +
    `<td width="50%" valign="top" style="padding-right:6px;">${cell(items[0])}</td>` +
    `<td width="50%" valign="top" style="padding-left:6px;">${cell(items[1])}</td>` +
    `</tr></table>`
  );
}

export interface ActivityItem {
  direction: 'in' | 'out' | 'other';
  title: string;
  body: string;
  href: string;
}

/** A list of movements (Explorer's followed wallets), each a link. */
export function activity(items: ActivityItem[]): string {
  const glyph = { in: '&#8595;', out: '&#8593;', other: '&#8645;' } as const;
  const rows = items
    .map((it, i) => {
      const edge = `border-top:1px solid ${LIGHT.line};${i === items.length - 1 ? `border-bottom:1px solid ${LIGHT.line};` : ''}`;
      return (
        `<tr>` +
        `<td class="c-line" width="44" valign="top" style="${edge}padding:14px 0;">` +
        `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td class="c-soft c-ink" width="32" height="32" align="center" bgcolor="${LIGHT.soft}" style="${BASE}width:32px;height:32px;border-radius:16px;background:${LIGHT.soft};color:${LIGHT.ink};font-size:16px;line-height:32px;">${glyph[it.direction]}</td></tr></table></td>` +
        `<td class="c-line" valign="top" style="${edge}padding:14px 0 14px 4px;">` +
        `<a href="${escapeHtml(it.href)}" class="c-ink" style="${BASE}display:block;font-size:15px;line-height:22px;color:${LIGHT.ink};text-decoration:none;">${escapeHtml(it.title)}</a>` +
        `<p class="c-muted" style="margin:2px 0 0;font-family:${MONO};font-size:12px;line-height:18px;color:${LIGHT.muted};word-break:break-all;">${escapeHtml(it.body)}</p></td>` +
        `<td class="c-line c-muted" width="20" align="right" valign="middle" style="${BASE}${edge}font-size:18px;color:${LIGHT.muted};">&rsaquo;</td>` +
        `</tr>`
      );
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 26px;">${rows}</table>`;
}

/** Someone's message, kept as typed (line breaks included). */
export function quote(text: string): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">` +
    `<tr><td class="c-soft" bgcolor="${LIGHT.soft}" style="background:${LIGHT.soft};border:1px solid ${LIGHT.line};border-radius:16px;padding:18px 20px;">` +
    `<p class="c-body" style="${BASE}margin:0;font-size:15px;line-height:24px;color:${LIGHT.body};white-space:pre-wrap;">${escapeHtml(text)}</p>` +
    `</td></tr></table>`
  );
}

export interface NewsItem {
  tag: string;
  title: string;
  text: string;
  link: { label: string; href: string };
}

/** One story of a newsletter, between hairlines. */
export function newsItem(it: NewsItem, first: boolean): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="c-line" style="${first ? '' : `border-top:1px solid ${LIGHT.line};`}padding:${first ? '4px' : '22px'} 0 22px;">` +
    `<p class="c-muted" style="margin:0 0 8px;font-family:${MONO};font-size:11px;line-height:14px;letter-spacing:.08em;text-transform:uppercase;color:${LIGHT.muted};">${escapeHtml(it.tag)}</p>` +
    subheading(it.title) +
    `<p class="c-body" style="${BASE}margin:0 0 10px;font-size:15px;line-height:24px;color:${LIGHT.body};">${rich(it.text)}</p>` +
    `<a href="${escapeHtml(it.link.href)}" class="c-ink" style="${BASE}font-size:15px;line-height:22px;color:${LIGHT.ink};text-decoration:underline;text-underline-offset:3px;">${escapeHtml(it.link.label)}&nbsp;&rarr;</a>` +
    `</td></tr></table>`
  );
}

export interface EmailLink {
  label: string;
  href: string;
}

export interface EmailFooter {
  /** Why this address got the email. Every Cosmos email says it. `**bold**` allowed. */
  reason: string;
  /** Defaults to Cosmos Pay at cosmospay.lat. */
  brand?: { name: string; href: string; host: string };
  /** Shown after the brand's host, e.g. privacy and terms, or notification settings. */
  links?: EmailLink[];
  /** Newsletters only: unsubscribe and preferences, plus the postal address the law asks for. */
  marketing?: { unsubscribe: EmailLink; preferences: EmailLink; address: string };
}

export interface EmailLayout {
  /** The document language (en, es, pt-BR, ...). */
  lang: string;
  /** The <title>; usually the subject. */
  title: string;
  /** The grey line inboxes show after the subject. Never a code or a secret. */
  preheader: string;
  /** The product shown beside the logo (Wallet, Payments, Explorer...), already translated. */
  label: string;
  footer: EmailFooter;
  /** Base URL of the logo and fonts; defaults to EMAIL_ASSETS. */
  assets?: string;
}

const DARK_RULES: [string, string][] = [
  ['.c-canvas', `background:${DARK.canvas}!important`],
  ['.c-card', `background:${DARK.card}!important;border-color:${DARK.line}!important`],
  ['.c-ink', `color:${DARK.ink}!important`],
  ['.c-body', `color:${DARK.body}!important`],
  ['.c-muted', `color:${DARK.muted}!important`],
  ['.c-soft', `background:${DARK.soft}!important;border-color:${DARK.line}!important`],
  ['.c-line', `border-color:${DARK.line}!important`],
  ['.c-link', `color:${DARK.link}!important`],
  ['.c-btn', `background:${DARK.ink}!important;border-color:${DARK.ink}!important;color:${DARK.canvas}!important`],
  ['.c-btn2', `background:transparent!important;border-color:${DARK.line}!important;color:${DARK.ink}!important`],
  ['.c-ok', `background:${DARK.okSoft}!important;color:${DARK.ok}!important`],
  ['.c-dotfill', `background:${DARK.ink}!important;color:${DARK.canvas}!important`],
  ['.l-light', 'display:none!important'],
  ['.l-dark', 'display:block!important;max-height:none!important;overflow:visible!important'],
];

function styles(assets: string): string {
  return (
    `@font-face{font-family:'Open Sauce One';font-style:normal;font-weight:300;src:url(${joinUrl(assets, 'fonts/OpenSauceOne-Light.woff2')}) format('woff2');}` +
    `@font-face{font-family:'Open Sauce One';font-style:normal;font-weight:400;src:url(${joinUrl(assets, 'fonts/OpenSauceOne-Regular.woff2')}) format('woff2');}` +
    `body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}` +
    `table,td{mso-table-lspace:0pt;mso-table-rspace:0pt;}` +
    `img{-ms-interpolation-mode:bicubic;}` +
    `a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;}` +
    `u+#body a{color:inherit;text-decoration:none;}` +
    `@media (max-width:600px){` +
    `.card-pad{padding:30px 22px 28px!important}` +
    `.h1{font-size:27px!important;line-height:33px!important}` +
    `.code{font-size:32px!important;letter-spacing:8px!important;padding-left:8px!important}` +
    `.stack{display:block!important;width:100%!important;padding-right:0!important}` +
    `.hide-sm{display:none!important}` +
    `.step-pad{padding:12px!important}` +
    `.step-gap{padding-left:10px!important}` +
    `}` +
    `@media (prefers-color-scheme:dark){${DARK_RULES.map(([sel, decl]) => `${sel}{${decl}}`).join('')}}`
  );
}

function footerRow(f: EmailFooter, assets: string): string {
  const brand = f.brand ?? { name: 'Cosmos Pay', href: 'https://cosmospay.lat', host: 'cosmospay.lat' };
  const linkStyle = `color:${LIGHT.muted};text-decoration:underline;text-underline-offset:2px;`;
  const sep = '&nbsp;&nbsp;&middot;&nbsp;&nbsp;';
  const anchor = (l: EmailLink) =>
    `<a href="${escapeHtml(l.href)}" class="c-muted" style="${linkStyle}">${escapeHtml(l.label)}</a>`;
  const line = (html: string, gap: number) =>
    `<p class="c-muted" style="${BASE}margin:0 0 ${gap}px;font-size:12px;line-height:18px;color:${LIGHT.muted};">${html}</p>`;
  const links = [{ label: brand.host, href: brand.href }, ...(f.links ?? [])].map(anchor).join(sep);
  const marketing = f.marketing
    ? line(anchor(f.marketing.unsubscribe) + sep + anchor(f.marketing.preferences), 8) +
      line(escapeHtml(f.marketing.address), 8)
    : '';
  return (
    `<tr><td style="padding:26px 6px 0;">` +
    line(rich(f.reason), 10) +
    marketing +
    line(`${escapeHtml(brand.name)}${sep}${links}`, 18) +
    `<img class="l-light" src="${escapeHtml(joinUrl(assets, 'icon-ink.png'))}" width="24" height="20" alt="" style="display:block;border:0;opacity:.5;">` +
    `<!--[if !mso]><!--><div class="l-dark" style="display:none;max-height:0;overflow:hidden;"><img src="${escapeHtml(joinUrl(assets, 'icon-white.png'))}" width="24" height="20" alt="" style="display:block;border:0;opacity:.5;"></div><!--<![endif]-->` +
    `</td></tr>`
  );
}

/** The whole document: preheader, logo row, the white card holding `body`, the footer. */
export function emailLayout(o: EmailLayout, body: string): string {
  const assets = o.assets ?? EMAIL_ASSETS;
  const preheader = escapeHtml(o.preheader) + '&#8199;&#847;'.repeat(60);
  return (
    `<!doctype html><html lang="${escapeHtml(o.lang)}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,address=no,email=no,date=no">` +
    `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">` +
    `<title>${escapeHtml(o.title)}</title>` +
    `<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->` +
    `<style>${styles(assets)}</style></head>` +
    `<body id="body" class="c-canvas" style="margin:0;padding:0;background:${LIGHT.canvas};">` +
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${LIGHT.canvas};">${preheader}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="c-canvas" bgcolor="${LIGHT.canvas}" style="background:${LIGHT.canvas};"><tr><td align="center" style="padding:36px 14px 44px;">` +
    `<!--[if mso]><table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0"><tr><td><![endif]-->` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${WIDTH}px;">` +
    // Logo row
    `<tr><td style="padding:0 6px 18px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
    `<td align="left" valign="middle"><a href="https://cosmospay.lat" style="text-decoration:none;">` +
    `<img class="l-light" src="${escapeHtml(joinUrl(assets, 'logo-ink.png'))}" width="120" height="20" alt="Cosmos" style="display:block;border:0;">` +
    `<!--[if !mso]><!--><div class="l-dark" style="display:none;max-height:0;overflow:hidden;"><img src="${escapeHtml(joinUrl(assets, 'logo-white.png'))}" width="120" height="20" alt="Cosmos" style="display:block;border:0;"></div><!--<![endif]-->` +
    `</a></td>` +
    `<td align="right" valign="middle" class="c-muted" style="${BASE}font-size:12px;line-height:16px;letter-spacing:.08em;text-transform:uppercase;color:${LIGHT.muted};">${escapeHtml(o.label)}</td>` +
    `</tr></table></td></tr>` +
    // Card
    `<tr><td class="c-card card-pad" bgcolor="${LIGHT.card}" style="background:${LIGHT.card};border:1px solid ${LIGHT.line};border-radius:24px;padding:40px 40px 36px;">${body}</td></tr>` +
    footerRow(o.footer, assets) +
    `</table>` +
    `<!--[if mso]></td></tr></table><![endif]-->` +
    `</td></tr></table></body></html>`
  );
}
