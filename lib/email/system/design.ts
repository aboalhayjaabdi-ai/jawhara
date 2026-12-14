// Jawhara's e-mail design system. Mirrors the storefront: monochrome black on white, Newsreader
// (serif) headings, Red Hat Text body, square corners, uppercase buttons with wide tracking -- no
// gradients, no emoji, no rounded "app" look.
//
// Every block is table-based with inline styles and HTML width/bgcolor attributes so it renders the
// same in Gmail (web + apps), Outlook (Word engine, which ignores most CSS), Apple Mail, iOS and
// Android. Web fonts load where supported (Apple Mail, iOS) and fall back to Georgia / Helvetica.
// The colour scheme is declared "light only" with explicit backgrounds, so clients that force a dark
// mode still keep text readable (black logo sits on its own white plate).
//
// Everything that takes text escapes it; parameters named `html` are trusted markup produced by
// this module or by an admin-edited template (sanitized before it is stored, see template-store).

import { escapeHtml, formatSek } from "./format";

export const EMAIL_COLORS = {
  ink: "#111111",
  body: "#333333",
  muted: "#6b6b6b",
  faint: "#9a9a9a",
  line: "#e6e6e6",
  panel: "#f6f5f3",
  page: "#f3f3f1",
  white: "#ffffff",
  accentSoft: "#efece7",
  critical: "#8a1c1c",
} as const;

const C = EMAIL_COLORS;
export const FONT_SERIF = "'Newsreader', Georgia, 'Times New Roman', serif";
export const FONT_SANS = "'Red Hat Text', 'Helvetica Neue', Helvetica, Arial, sans-serif";
export const FONT_MONO = "'SFMono-Regular', Menlo, Consolas, 'Courier New', monospace";

export const LOGO_URL = "https://jghzjdirxdxtshywezxz.supabase.co/storage/v1/object/public/email-assets/logo-v1.png";

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://jawhara.se").replace(/\/$/, "");
}

/** Only http(s)/mailto links ever reach an e-mail; anything else becomes the site's home page. */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed) && !/\s/.test(trimmed) && !/undefined|null/.test(trimmed.replace(/^https?:\/\/[^/]+/, ""))) return trimmed;
  return null;
}

/**
 * A product image suitable for e-mail. Product-media objects use the pre-generated WebP width
 * variant (lib/supabase/upload-with-variants.ts) -- NEVER Supabase's /render/image endpoint, which
 * counts against the plan's Storage Image Transformations quota (100 origin images/month) and
 * was blown through by mail opens. Other absolute URLs pass through unchanged.
 */
export function emailImageUrl(url: string | null | undefined, size = 160): string | null {
  const safe = safeUrl(url);
  if (!safe || safe.startsWith("mailto:")) return null;
  const original = safe.replace(/\.w(480|960|1600)\.webp$/i, "");
  if (/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/product-media\/[^?]+$/.test(original)) {
    return `${original}.w${size <= 480 ? 480 : 960}.webp`;
  }
  return original;
}

/* ------------------------------------------------------------------ text blocks */

export function heading(text: string, opts: { size?: number; align?: "left" | "center"; margin?: string } = {}): string {
  const size = opts.size ?? 28;
  return `<h1 style="margin:${opts.margin ?? "0 0 16px"};font-family:${FONT_SERIF};font-weight:400;font-size:${size}px;line-height:1.2;letter-spacing:-0.01em;color:${C.ink};text-align:${opts.align ?? "left"};">${escapeHtml(text)}</h1>`;
}

export function subheading(text: string): string {
  return `<h2 style="margin:28px 0 12px;font-family:${FONT_SANS};font-weight:600;font-size:11px;line-height:1.4;letter-spacing:0.14em;text-transform:uppercase;color:${C.ink};">${escapeHtml(text)}</h2>`;
}

export function paragraph(html: string, opts: { muted?: boolean; size?: number; align?: "left" | "center"; margin?: string } = {}): string {
  return `<p style="margin:${opts.margin ?? "0 0 14px"};font-family:${FONT_SANS};font-size:${opts.size ?? 15}px;line-height:1.65;color:${opts.muted ? C.muted : C.body};text-align:${opts.align ?? "left"};">${html}</p>`;
}

/** Admin-edited rich text (already sanitized): normalizes bare <p> tags to the body style. */
export function richText(html: string | null | undefined): string {
  if (!html || !html.trim()) return "";
  const styled = html
    .replace(/<p>/gi, `<p style="margin:0 0 14px;font-family:${FONT_SANS};font-size:15px;line-height:1.65;color:${C.body};">`)
    .replace(/<a href=/gi, `<a style="color:${C.ink};text-decoration:underline;" href=`)
    .replace(/<ul>/gi, `<ul style="margin:0 0 14px;padding-left:20px;font-family:${FONT_SANS};font-size:15px;line-height:1.65;color:${C.body};">`)
    .replace(/<strong>/gi, `<strong style="color:${C.ink};">`);
  return /^\s*</.test(styled) ? styled : paragraph(styled);
}

export function link(label: string, url: string): string {
  const href = safeUrl(url);
  if (!href) return escapeHtml(label);
  return `<a href="${escapeHtml(href)}" style="color:${C.ink};text-decoration:underline;">${escapeHtml(label)}</a>`;
}

/* ------------------------------------------------------------------ buttons */

/**
 * Bulletproof button: the colour sits on the table cell (Outlook honours td bgcolor + padding), the
 * link fills it for every other client. Returns "" for a missing/unsafe URL -- a broken button is
 * never rendered.
 */
export function button(label: string, url: string | null | undefined, opts: { variant?: "primary" | "secondary"; align?: "left" | "center"; full?: boolean; margin?: string } = {}): string {
  const href = safeUrl(url);
  if (!href || !label) return "";
  const primary = (opts.variant ?? "primary") === "primary";
  const bg = primary ? C.ink : C.white;
  const fg = primary ? C.white : C.ink;
  const width = opts.full ? ' width="100%"' : "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${width} align="${opts.align === "center" ? "center" : "left"}" style="margin:${opts.margin ?? "8px 0 24px"};border-collapse:collapse;${opts.full ? "width:100%;" : ""}">
<tr><td align="center" bgcolor="${bg}" style="background-color:${bg};border:1px solid ${C.ink};padding:0;">
<a href="${escapeHtml(href)}" target="_blank" style="display:block;padding:15px 34px;font-family:${FONT_SANS};font-size:12px;font-weight:600;line-height:1.2;letter-spacing:0.16em;text-transform:uppercase;color:${fg};text-decoration:none;text-align:center;">${escapeHtml(label)}</a>
</td></tr></table>
<div style="clear:both;line-height:0;font-size:0;">&nbsp;</div>`;
}

/* ------------------------------------------------------------------ structure */

export function divider(margin = "24px 0"): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:${margin};"><tr><td height="1" style="height:1px;line-height:1px;font-size:1px;background-color:${C.line};" bgcolor="${C.line}">&nbsp;</td></tr></table>`;
}

export function spacer(height = 16): string {
  return `<div style="height:${height}px;line-height:${height}px;font-size:1px;">&nbsp;</div>`;
}

/** Grey panel with an optional small caps title. */
export function panel(innerHtml: string, opts: { title?: string; tone?: "panel" | "outline" } = {}): string {
  const outline = opts.tone === "outline";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border-collapse:collapse;">
<tr><td bgcolor="${outline ? C.white : C.panel}" style="background-color:${outline ? C.white : C.panel};${outline ? `border:1px solid ${C.line};` : ""}padding:20px 22px;">
${opts.title ? `<div style="margin:0 0 8px;font-family:${FONT_SANS};font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:${C.muted};">${escapeHtml(opts.title)}</div>` : ""}
${innerHtml}
</td></tr></table>`;
}

/** Label/value rows ("Ordernummer  #9010099"). Rows with an empty value are dropped. */
export function keyValue(rows: Array<[string, string | null | undefined]>, opts: { bold?: boolean } = {}): string {
  const visible = rows.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");
  if (!visible.length) return "";
  const tr = visible
    .map(
      ([k, v]) => `<tr>
<td valign="top" style="padding:4px 16px 4px 0;font-family:${FONT_SANS};font-size:14px;line-height:1.5;color:${C.muted};white-space:nowrap;">${escapeHtml(k)}</td>
<td valign="top" align="right" style="padding:4px 0;font-family:${FONT_SANS};font-size:14px;line-height:1.5;color:${C.ink};${opts.bold ? "font-weight:600;" : ""}">${escapeHtml(v)}</td></tr>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${tr}</table>`;
}

/* ------------------------------------------------------------------ order blocks */

export type EmailItem = {
  title: string;
  variantTitle?: string | null;
  qty: number;
  unitPrice?: number | null;
  imageUrl?: string | null;
  note?: string | null;
  url?: string | null;
};

function itemImage(item: EmailItem, size: number): string {
  const src = emailImageUrl(item.imageUrl, size * 2);
  const alt = escapeHtml([item.title, item.variantTitle].filter(Boolean).join(" – "));
  if (src) {
    return `<img src="${escapeHtml(src)}" width="${size}" height="${size}" alt="${alt}" style="display:block;width:${size}px;height:${size}px;border:0;outline:none;text-decoration:none;background-color:${C.panel};object-fit:contain;" />`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="${size}" height="${size}" align="center" valign="middle" bgcolor="${C.panel}" style="width:${size}px;height:${size}px;background-color:${C.panel};font-family:${FONT_SERIF};font-size:11px;letter-spacing:0.12em;color:${C.faint};">J</td></tr></table>`;
}

/** Product rows: image, title, variant, quantity and (optionally) line price. */
export function itemsTable(items: EmailItem[], opts: { showPrice?: boolean; imageSize?: number } = {}): string {
  if (!items.length) return "";
  const size = opts.imageSize ?? 72;
  const rows = items
    .map((i, idx) => {
      const title = i.url && safeUrl(i.url) ? `<a href="${escapeHtml(safeUrl(i.url)!)}" style="color:${C.ink};text-decoration:none;">${escapeHtml(i.title)}</a>` : escapeHtml(i.title);
      const meta = [i.variantTitle ? escapeHtml(i.variantTitle) : null, `Antal: ${Math.max(1, Number(i.qty) || 1)}`, i.note ? escapeHtml(i.note) : null].filter(Boolean).join("<br/>");
      const price = opts.showPrice && i.unitPrice !== null && i.unitPrice !== undefined ? formatSek(Number(i.unitPrice) * (Number(i.qty) || 1)) : "";
      return `<tr>
<td width="${size}" valign="top" style="padding:${idx === 0 ? "0" : "16px"} 16px 16px 0;width:${size}px;${idx > 0 ? `border-top:1px solid ${C.line};` : ""}">${itemImage(i, size)}</td>
<td valign="top" style="padding:${idx === 0 ? "0" : "16px"} 0 16px;${idx > 0 ? `border-top:1px solid ${C.line};` : ""}font-family:${FONT_SANS};font-size:14px;line-height:1.5;color:${C.ink};">
<div style="font-weight:600;">${title}</div>
<div style="color:${C.muted};font-size:13px;margin-top:2px;">${meta}</div></td>
${opts.showPrice ? `<td valign="top" align="right" style="padding:${idx === 0 ? "0" : "16px"} 0 16px 12px;${idx > 0 ? `border-top:1px solid ${C.line};` : ""}font-family:${FONT_SANS};font-size:14px;line-height:1.5;color:${C.ink};white-space:nowrap;">${price}</td>` : ""}
</tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 8px;">${rows}</table>`;
}

/** Order totals; the last row is the grand total. */
export function totals(rows: Array<{ label: string; value: string; strong?: boolean }>): string {
  const tr = rows
    .map(
      (r) => `<tr>
<td style="padding:${r.strong ? "12px" : "4px"} 0 4px;${r.strong ? `border-top:1px solid ${C.ink};` : ""}font-family:${FONT_SANS};font-size:${r.strong ? 15 : 14}px;line-height:1.5;color:${r.strong ? C.ink : C.muted};${r.strong ? "font-weight:600;" : ""}">${escapeHtml(r.label)}</td>
<td align="right" style="padding:${r.strong ? "12px" : "4px"} 0 4px;${r.strong ? `border-top:1px solid ${C.ink};` : ""}font-family:${FONT_SANS};font-size:${r.strong ? 15 : 14}px;line-height:1.5;color:${C.ink};${r.strong ? "font-weight:600;" : ""}white-space:nowrap;">${escapeHtml(r.value)}</td></tr>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:8px 0 20px;">${tr}</table>`;
}

export type AddressLike = { name?: string | null; address1?: string | null; address2?: string | null; zip?: string | null; city?: string | null; country?: string | null } | null | undefined;

export function addressLines(a: AddressLike): string {
  if (!a) return "";
  return [a.name, a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" "), a.country]
    .map((l) => (l ?? "").trim())
    .filter(Boolean)
    .map(escapeHtml)
    .join("<br/>");
}

export function addressBlock(title: string, a: AddressLike): string {
  const lines = addressLines(a);
  if (!lines) return "";
  return `<div style="margin:0 0 20px;font-family:${FONT_SANS};font-size:14px;line-height:1.6;color:${C.body};">
<div style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:${C.muted};">${escapeHtml(title)}</div>${lines}</div>`;
}

/**
 * The order's journey as four steps. `current` is the index of the step the order is at; steps
 * before it are done. Pure table cells -- no CSS circles that Outlook would drop.
 */
export function statusSteps(labels: string[], current: number): string {
  const width = Math.floor(100 / labels.length);
  const cells = labels
    .map((label, i) => {
      const done = i <= current;
      return `<td width="${width}%" valign="top" style="padding:0 2px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="3" bgcolor="${done ? C.ink : C.line}" style="height:3px;line-height:3px;font-size:1px;background-color:${done ? C.ink : C.line};">&nbsp;</td></tr></table>
<div style="margin-top:8px;font-family:${FONT_SANS};font-size:10px;line-height:1.3;letter-spacing:0.12em;text-transform:uppercase;color:${done ? C.ink : C.faint};font-weight:${i === current ? 600 : 400};">${escapeHtml(label)}</div></td>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 28px;border-collapse:collapse;"><tr>${cells}</tr></table>`;
}

export type ShipmentLine = { trackingNumber: string; carrier?: string | null };

/** Tracking numbers in a panel. Only real tracking numbers are ever passed in. */
export function trackingCard(shipments: ShipmentLine[], title = "Spårningsnummer"): string {
  const real = shipments.filter((s) => s.trackingNumber && s.trackingNumber.trim());
  if (!real.length) return "";
  const lines = real
    .map(
      (s) => `<div style="margin:2px 0;font-family:${FONT_MONO};font-size:15px;line-height:1.6;letter-spacing:0.04em;color:${C.ink};">${escapeHtml(s.trackingNumber.trim())}${
        s.carrier ? `<span style="font-family:${FONT_SANS};letter-spacing:0;font-size:12px;color:${C.muted};">&nbsp;&nbsp;${escapeHtml(s.carrier)}</span>` : ""
      }</div>`
    )
    .join("");
  return panel(lines, { title });
}

export type GridProduct = { title: string; price?: number | null; imageUrl?: string | null; url: string };

/** Two-column product grid (recommendations, back in stock). Stacks on narrow screens. */
export function productGrid(products: GridProduct[]): string {
  const list = products.filter((p) => safeUrl(p.url)).slice(0, 4);
  if (!list.length) return "";
  const cell = (p: GridProduct) => {
    const img = emailImageUrl(p.imageUrl, 520);
    const href = escapeHtml(safeUrl(p.url)!);
    return `<td class="j-col" width="50%" valign="top" style="padding:0 6px 20px;">
<a href="${href}" style="text-decoration:none;color:${C.ink};">
${img ? `<img src="${escapeHtml(img)}" width="252" alt="${escapeHtml(p.title)}" style="display:block;width:100%;max-width:252px;height:auto;border:0;background-color:${C.panel};" />` : ""}
<div style="margin-top:10px;font-family:${FONT_SANS};font-size:14px;line-height:1.4;color:${C.ink};">${escapeHtml(p.title)}</div>
${p.price !== null && p.price !== undefined ? `<div style="margin-top:2px;font-family:${FONT_SANS};font-size:13px;color:${C.muted};">${escapeHtml(formatSek(p.price))}</div>` : ""}
</a></td>`;
  };
  const rows: string[] = [];
  for (let i = 0; i < list.length; i += 2) {
    rows.push(`<tr>${cell(list[i])}${list[i + 1] ? cell(list[i + 1]) : '<td class="j-col" width="50%" style="padding:0 6px;">&nbsp;</td>'}</tr>`);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 -6px;border-collapse:collapse;">${rows.join("")}</table>`;
}

/** A short notice line, e.g. a test banner or an important caveat. */
export function notice(html: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td style="border-left:2px solid ${C.ink};padding:4px 0 4px 14px;font-family:${FONT_SANS};font-size:14px;line-height:1.6;color:${C.body};">${html}</td></tr></table>`;
}

/* ------------------------------------------------------------------ document */

export type FooterKind = "transactional" | "marketing" | "support";

export type DocumentOptions = {
  preheader?: string | null;
  bodyHtml: string;
  footer: FooterKind;
  unsubscribeUrl?: string | null;
  /** Shown in the marketing footer: why the recipient gets this e-mail. */
  marketingReason?: string | null;
  testBanner?: string | null;
  lang?: string;
};

function footerHtml(opts: DocumentOptions): string {
  const site = siteUrl();
  const host = site.replace(/^https?:\/\//, "");
  const small = `font-family:${FONT_SANS};font-size:12px;line-height:1.7;color:${C.muted};`;
  if (opts.footer === "support") {
    return "";
  }
  const help =
    opts.footer === "marketing"
      ? ""
      : `<p style="margin:0 0 10px;${small}">Frågor om din beställning? Svara på det här mejlet så hjälper vi dig.</p>`;
  const links = `<p style="margin:0 0 10px;${small}"><a href="${site}/sparra-mitt-paket" style="color:${C.muted};text-decoration:underline;">Spåra paket</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${site}/pages/frakt-och-retur" style="color:${C.muted};text-decoration:underline;">Frakt och retur</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${site}/pages/vanliga-fragor" style="color:${C.muted};text-decoration:underline;">Vanliga frågor</a></p>`;
  const unsub =
    opts.footer === "marketing"
      ? `<p style="margin:0 0 10px;${small}">${escapeHtml(opts.marketingReason || "Du får det här mejlet eftersom du har godkänt nyhetsbrev och erbjudanden från Jawhara.")}${
          opts.unsubscribeUrl ? ` <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:${C.muted};text-decoration:underline;">Avregistrera dig</a>.` : ""
        }</p>`
      : "";
  return `${help}${links}${unsub}<p style="margin:0;${small}">Jawhara · <a href="${site}" style="color:${C.muted};text-decoration:none;">${escapeHtml(host)}</a></p>`;
}

/** The full HTML document around a body. 600px column, full-bleed on phones. */
export function emailDocument(opts: DocumentOptions): string {
  const site = siteUrl();
  const pre = (opts.preheader ?? "").trim();
  const preheaderHtml = pre
    ? `<div data-text="skip" style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(pre)}${"&#847;&zwnj;&nbsp;".repeat(30)}</div>`
    : "";
  const support = opts.footer === "support";
  const test = opts.testBanner
    ? `<tr><td bgcolor="${C.ink}" style="background-color:${C.ink};padding:10px 24px;font-family:${FONT_SANS};font-size:12px;letter-spacing:0.08em;color:${C.white};text-align:center;" data-text="skip">${escapeHtml(opts.testBanner)}</td></tr>`
    : "";
  const footer = footerHtml(opts);
  return `<!DOCTYPE html>
<html lang="${opts.lang ?? "sv"}" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<meta name="x-apple-disable-message-reformatting" />
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />
<meta name="color-scheme" content="light only" />
<meta name="supported-color-schemes" content="light only" />
<title></title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500&family=Red+Hat+Text:wght@400;600&display=swap" rel="stylesheet" />
<style>
:root{color-scheme:light only;supported-color-schemes:light only;}
body{margin:0;padding:0;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table,td{mso-table-lspace:0pt;mso-table-rspace:0pt;}
img{-ms-interpolation-mode:bicubic;}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;}
u + #body a{color:inherit;text-decoration:none;}
@media only screen and (max-width:620px){
  .j-container{width:100%!important;}
  .j-pad{padding-left:22px!important;padding-right:22px!important;}
  .j-col{display:block!important;width:100%!important;}
  h1{font-size:26px!important;}
}
</style>
</head>
<body id="body" style="margin:0;padding:0;background-color:${support ? C.white : C.page};" bgcolor="${support ? C.white : C.page}">
${preheaderHtml}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${support ? C.white : C.page}" style="background-color:${support ? C.white : C.page};">
<tr><td align="center" style="padding:${support ? "0" : "24px 0"};">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" class="j-container" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.white}" style="width:600px;max-width:600px;background-color:${C.white};">
${test}
${
  support
    ? ""
    : `<tr><td class="j-pad" align="center" bgcolor="${C.white}" style="padding:36px 48px 28px;background-color:${C.white};border-bottom:1px solid ${C.line};">
<a href="${site}" target="_blank" style="text-decoration:none;"><img src="${LOGO_URL}" width="150" height="42" alt="JAWHARA" style="display:block;width:150px;height:42px;border:0;outline:none;font-family:${FONT_SERIF};font-size:22px;letter-spacing:0.2em;color:${C.ink};" /></a>
</td></tr>`
}
<tr><td class="j-pad" bgcolor="${C.white}" style="padding:${support ? "8px 24px 24px" : "40px 48px 16px"};background-color:${C.white};font-family:${FONT_SANS};font-size:15px;line-height:1.65;color:${C.body};text-align:left;">
${opts.bodyHtml}
</td></tr>
${footer ? `<tr><td class="j-pad" bgcolor="${C.white}" style="padding:24px 48px 36px;background-color:${C.white};border-top:1px solid ${C.line};">${footer}</td></tr>` : ""}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}
