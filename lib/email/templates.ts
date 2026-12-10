// Pure template builders for the e-mails that existed before the e-mail system (shipping,
// cancellation, refund, review request, tracking reminder, delivery check). Same signatures as
// before -- callers are unchanged -- but rendered with the shared design system
// (lib/email/system/design.ts), so every e-mail Jawhara sends looks the same. The editable prose
// (subject/heading/intro/outro) comes from email_templates; the data-driven parts (order number,
// line items, totals, address, tracking) are never free text.

import {
  addressBlock,
  button,
  emailDocument,
  heading as headingBlock,
  itemsTable,
  keyValue,
  link,
  notice,
  panel,
  richText,
  statusSteps,
  subheading,
  totals as totalsBlock,
  trackingCard,
  FONT_SANS,
  EMAIL_COLORS,
  emailImageUrl,
} from "./system/design";
import { escapeHtml, formatSek } from "./system/format";

export type OrderLineItem = { title: string; variantTitle?: string | null; qty: number; unitPrice: number; imageUrl?: string | null };
export type ShippingAddress = {
  name?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  zip?: string | null;
  country?: string | null;
} | null;

/** The editable portion of a template, as stored in email_templates (either its live or draft
 * columns) -- {{orderNumber}} in `subject` is substituted by each builder below. */
export type EmailTemplateContent = { subject: string; heading: string; introHtml: string; outroHtml: string | null; preheader?: string | null; buttonLabel?: string | null };

function substitute(text: string, orderNumber: string) {
  return text.replace(/\{\{\s*orderNumber\s*\}\}/g, orderNumber).replace(/ ?\{\{\s*firstName\s*\}\}/g, "").replace(/\{\{[^}]*\}\}/g, "");
}

function layout(content: EmailTemplateContent, orderNumber: string, bodyHtml: string, preheader?: string) {
  return emailDocument({
    preheader: content.preheader ? substitute(content.preheader, orderNumber) : preheader ?? null,
    bodyHtml: `${headingBlock(substitute(content.heading, orderNumber))}\n${bodyHtml}`,
    footer: "transactional",
  });
}

function prose(html: string | null | undefined, orderNumber: string) {
  return richText(substitute(html ?? "", orderNumber));
}

function items(list: OrderLineItem[], showPrice = true) {
  return itemsTable(
    list.map((i) => ({ title: i.title, variantTitle: i.variantTitle ?? null, qty: i.qty, unitPrice: i.unitPrice, imageUrl: i.imageUrl ?? null })),
    { showPrice }
  );
}

function orderFacts(orderNumber: string, extra: Array<[string, string | null | undefined]> = []) {
  return panel(keyValue([["Ordernummer", orderNumber], ...extra]));
}

export type AppliedDiscountSummary = { title: string; amountOff: number };

export function orderConfirmationTemplate(
  content: EmailTemplateContent,
  params: {
    orderNumber: string;
    items: OrderLineItem[];
    subtotal: number;
    discountTotal: number;
    appliedDiscounts?: AppliedDiscountSummary[];
    vat: number;
    shipping: number;
    shippingMethod?: string;
    total: number;
    shippingAddress: ShippingAddress;
  }
) {
  const { orderNumber, subtotal, discountTotal, appliedDiscounts, vat, shipping, shippingMethod, total, shippingAddress } = params;
  // Each discount by name when the breakdown is available; one combined "Rabatt" row otherwise.
  const discountRows =
    appliedDiscounts && appliedDiscounts.length > 0
      ? appliedDiscounts.map((d) => ({ label: d.title, value: `−${formatSek(d.amountOff)}` }))
      : discountTotal > 0
        ? [{ label: "Rabatt", value: `−${formatSek(discountTotal)}` }]
        : [];
  const body = `
    ${prose(content.introHtml, orderNumber)}
    ${orderFacts(orderNumber)}
    ${items(params.items)}
    ${totalsBlock([
      { label: "Delsumma", value: formatSek(subtotal) },
      ...discountRows,
      ...(vat > 0 ? [{ label: "Varav moms", value: formatSek(vat) }] : []),
      { label: shippingMethod ? `Frakt (${shippingMethod})` : "Frakt", value: shipping > 0 ? formatSek(shipping) : "Gratis" },
      { label: "Totalt", value: formatSek(total), strong: true },
    ])}
    ${addressBlock("Leveransadress", shippingAddress)}
    ${prose(content.outroHtml, orderNumber)}
  `;
  return { subject: substitute(content.subject, orderNumber), html: layout(content, orderNumber, body) };
}

export function shippingConfirmationTemplate(
  content: EmailTemplateContent,
  params: {
    orderNumber: string;
    items: OrderLineItem[];
    shippingAddress: ShippingAddress;
    trackingNumber?: string | null;
    carrier?: string | null;
    // Jawhara's own tracking page, pre-identified via a signed per-order token -- never an
    // external carrier URL. Always provided by the caller once a fulfillment exists.
    trackingPageUrl: string;
    // Items of the order that are NOT in this shipment and not yet shipped. When present this is a
    // partial shipment: the heading and subject say so, and these are listed as "skickas separat".
    remainingItems?: OrderLineItem[];
    firstName?: string | null;
  }
) {
  const { orderNumber, shippingAddress, trackingNumber, carrier, trackingPageUrl, remainingItems = [] } = params;
  const partial = remainingItems.length > 0;
  const intro = prose(content.introHtml.replace(/\{\{\s*firstName\s*\}\}/g, params.firstName ? escapeHtml(params.firstName) : ""), orderNumber);
  const body = `
    ${statusSteps(["Beställd", "Skickad", "På väg", "Levererad"], 1)}
    ${intro}
    ${partial ? notice("Det här är en del av din beställning. Resten skickas separat och du får ett eget mejl när den är på väg.") : ""}
    ${orderFacts(orderNumber)}
    ${trackingNumber ? trackingCard([{ trackingNumber, carrier }]) : ""}
    ${button(content.buttonLabel || "Spåra paketet", trackingPageUrl)}
    ${partial ? subheading("I det här paketet") : ""}
    ${items(params.items, false)}
    ${partial ? subheading("Skickas separat") + items(remainingItems, false) : ""}
    ${addressBlock("Leveransadress", shippingAddress)}
    ${prose(content.outroHtml, orderNumber)}
  `;
  const subject = partial ? `En del av din beställning är på väg – ${orderNumber}` : substitute(content.subject, orderNumber);
  const headingContent = partial ? { ...content, heading: "En del av din beställning är på väg" } : content;
  return { subject, html: layout(headingContent, orderNumber, body) };
}

export function refundNotificationTemplate(
  content: EmailTemplateContent,
  params: { orderNumber: string; refundAmount: number; reason?: string | null; items?: OrderLineItem[]; partial?: boolean }
) {
  const { orderNumber, refundAmount, reason } = params;
  const body = `
    ${prose(content.introHtml, orderNumber)}
    ${orderFacts(orderNumber, [
      [params.partial ? "Delvis återbetalning" : "Återbetalt belopp", formatSek(refundAmount)],
      ["Anledning", reason ?? null],
    ])}
    ${params.items && params.items.length > 0 ? items(params.items, false) : ""}
    ${prose(content.outroHtml, orderNumber)}
  `;
  return { subject: substitute(content.subject, orderNumber), html: layout(content, orderNumber, body) };
}

export type ReviewRequestItem = { title: string; variantTitle?: string | null; imageUrl?: string | null; reviewUrl: string };

function reviewItemsTable(list: ReviewRequestItem[]) {
  const C = EMAIL_COLORS;
  const rows = list
    .map((i, idx) => {
      const src = emailImageUrl(i.imageUrl, 144);
      const alt = escapeHtml([i.title, i.variantTitle].filter(Boolean).join(" – "));
      const img = src
        ? `<img src="${escapeHtml(src)}" width="72" height="72" alt="${alt}" style="display:block;width:72px;height:72px;border:0;background-color:${C.panel};" />`
        : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="72" height="72" bgcolor="${C.panel}" style="width:72px;height:72px;background-color:${C.panel};">&nbsp;</td></tr></table>`;
      const border = idx > 0 ? `border-top:1px solid ${C.line};` : "";
      return `<tr>
<td width="72" valign="middle" style="padding:14px 16px 14px 0;${border}">${img}</td>
<td valign="middle" style="padding:14px 0;${border}font-family:${FONT_SANS};font-size:14px;line-height:1.5;color:${C.ink};"><div style="font-weight:600;">${escapeHtml(i.title)}</div>${i.variantTitle ? `<div style="color:${C.muted};font-size:13px;">${escapeHtml(i.variantTitle)}</div>` : ""}
<div style="margin-top:6px;font-size:13px;">${link("Skriv en recension", i.reviewUrl)}</div></td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:8px 0 16px;">${rows}</table>`;
}

export function reviewRequestTemplate(content: EmailTemplateContent, params: { orderNumber: string; items: ReviewRequestItem[] }) {
  const { orderNumber } = params;
  const body = `
    ${prose(content.introHtml, orderNumber)}
    ${reviewItemsTable(params.items)}
    ${params.items.length === 1 ? button(content.buttonLabel || "Skriv en recension", params.items[0].reviewUrl) : ""}
    ${prose(content.outroHtml, orderNumber)}
  `;
  return { subject: substitute(content.subject, orderNumber), html: layout(content, orderNumber, body) };
}

export function orderCancellationTemplate(
  content: EmailTemplateContent,
  params: { orderNumber: string; items: OrderLineItem[]; reason?: string | null }
) {
  const { orderNumber, reason } = params;
  const body = `
    ${prose(content.introHtml, orderNumber)}
    ${orderFacts(orderNumber, [["Anledning", reason ?? null]])}
    ${params.items.length > 0 ? items(params.items) : ""}
    ${prose(content.outroHtml, orderNumber)}
  `;
  return { subject: substitute(content.subject, orderNumber), html: layout(content, orderNumber, body) };
}

/**
 * The reminder sent 7 days after a shipment's tracking was added (see lib/email/tracking-reminders.ts).
 * Deliberately not a copy of the shipping confirmation: no line items, prices or address -- just
 * where the parcel is in its journey, its tracking number(s), and one button to the tracking page.
 */
export function trackingReminderTemplate(
  content: EmailTemplateContent,
  params: {
    orderNumber: string;
    shipments: Array<{ trackingNumber: string; carrier?: string | null }>;
    // Jawhara's own tracking page, pre-identified via a signed per-order token.
    trackingPageUrl: string;
  }
) {
  const { orderNumber, shipments, trackingPageUrl } = params;
  const body = `
    ${statusSteps(["Beställd", "Skickad", "På väg", "Levererad"], 2)}
    ${prose(content.introHtml, orderNumber)}
    ${trackingCard(shipments, `Order ${orderNumber} · Spårningsnummer`)}
    ${button(content.buttonLabel || "Spåra ditt paket", trackingPageUrl)}
    ${prose(content.outroHtml, orderNumber)}
  `;
  return { subject: substitute(content.subject, orderNumber), html: layout(content, orderNumber, body) };
}

/**
 * "Har du fått ditt paket?" -- sent 25 days after the order was placed (see
 * lib/email/delivery-check.ts). Its job is to make contacting Jawhara the obvious first step for a
 * customer whose parcel has not arrived, before they turn to their bank or card issuer: two short
 * answers ("Inte fått det?" / "Fått det?") and one contact button.
 */
export function deliveryCheckTemplate(
  content: EmailTemplateContent,
  params: { orderNumber: string; contactUrl: string; trackingPageUrl: string; reviewItems?: ReviewRequestItem[]; firstName?: string | null }
) {
  const { orderNumber, contactUrl, trackingPageUrl, reviewItems = [], firstName } = params;
  // "Hej {{firstName}}!" becomes "Hej Sara!", or "Hej!" when the order has no name.
  const intro = richText(
    content.introHtml.replace(/\{\{\s*orderNumber\s*\}\}/g, escapeHtml(orderNumber)).replace(/ ?\{\{\s*firstName\s*\}\}/g, firstName ? ` ${escapeHtml(firstName)}` : "")
  );
  const box = (title: string, text: string) =>
    panel(`<div style="font-family:${FONT_SANS};font-size:15px;font-weight:600;color:${EMAIL_COLORS.ink};margin:0 0 6px;">${escapeHtml(title)}</div><div style="font-family:${FONT_SANS};font-size:14px;line-height:1.65;color:${EMAIL_COLORS.body};">${text}</div>`, {
      tone: "outline",
    });
  const body = `
    ${intro}
    ${box(
      "Har du inte fått ditt paket?",
      "Hör av dig till oss <strong>innan du vänder dig till din bank eller Klarna</strong> – det går mycket snabbare och vi hjälper dig att lösa det. Svara på det här mejlet eller tryck på knappen nedan."
    )}
    ${button("Kontakta oss", contactUrl, { margin: "0 0 12px" })}
    <p style="margin:0 0 28px;font-family:${FONT_SANS};font-size:13px;">${link("Se var ditt paket är", trackingPageUrl)}</p>
    ${box("Har du fått ditt paket?", "Vad roligt! Vi hoppas att du är nöjd med din beställning.")}
    ${reviewItems.length ? subheading("Skriv en recension") + reviewItemsTable(reviewItems) : ""}
    ${prose(content.outroHtml, orderNumber)}
  `;
  return { subject: substitute(content.subject, orderNumber), html: layout(content, orderNumber, body) };
}
