import { supabaseService } from "@/lib/supabase/service-client";
import { loadOrderContext, displayOrderNumber, isPaid, type OrderContext } from "@/lib/email/system/order-context";
import { CASE_STATUSES } from "@/lib/email/cases";
import { formatDate, formatSek, htmlToText, stockholmDateKey } from "@/lib/email/system/format";
import { siteUrl } from "@/lib/email/system/design";
import { isOldOrder, OLD_ORDER_LINE } from "./old-orders";
import { deliveryTimeLines } from "@/lib/email/system/delivery-times";
import { matchConversationOrder, ORDER_MATCH_LABEL } from "@/lib/email/inbox/order-match";
import { orderEstimateLines } from "@/lib/tracking/delivery-estimate";

if (typeof window !== "undefined") {
  throw new Error("lib/email/ai/facts.ts must never be imported into client code");
}

/**
 * Deterministic fact gathering for the AI: everything is read from our own database before the
 * single model call, so the model never looks anything up and can only use what is listed here.
 * Data minimisation: no e-mail addresses, phone numbers, street addresses, payment details,
 * purchase prices, supplier data or internal notes are ever included.
 */

export type GatheredFacts = {
  text: string;
  identityVerified: boolean;
  orderId: string | null;
  /** Order numbers, tracking numbers and URLs the reply may mention. */
  allowedRefs: string[];
};

const STATUS_SV: Record<string, string> = {
  delivered: "levererad",
  in_transit: "på väg",
  out_for_delivery: "ute för utdelning",
  available_for_pickup: "finns att hämta hos ombud",
  info_received: "transportören har fått informationen men paketet är inte inskannat ännu",
  exception: "avvikelse hos transportören",
  failed_attempt: "misslyckat leveransförsök",
  returning: "på väg tillbaka till avsändaren",
  not_found: "ingen spårningsinformation ännu",
  expired: "spårningen har slutat uppdateras",
};

function carrierStatusText(s: string | null): string | null {
  if (!s) return null;
  const key = s.toLowerCase().replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
  return STATUS_SV[key] ?? STATUS_SV[s.toLowerCase()] ?? s;
}

function financialText(ctx: OrderContext): string {
  const fs = (ctx.financialStatus ?? "").toLowerCase();
  if (fs === "refunded") return "helt återbetald";
  if (fs === "partially_refunded") return "delvis återbetald";
  if (isPaid(ctx)) return "betald";
  if (fs === "pending" || fs === "authorized") return "betalning inte slutförd";
  return fs || "okänd";
}

function formatDateTime(isoStr: string): string {
  return new Date(isoStr).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

const CANCEL_WINDOW_MS = 24 * 3_600_000;

/** Owner's rule: an order can be cancelled within 24 hours of the purchase, if nothing has shipped. */
export function cancellationLine(order: { createdAt: string; cancelledAt: string | null; shipped: boolean }): string | null {
  if (order.cancelledAt) return null;
  if (order.shipped) return "Avbokning: ordern har skickats och kan inte avbrytas. Kunden kan returnera när paketet har kommit fram.";
  return `Avbokning: kan avbrytas om kunden skrev senast ${formatDateTime(new Date(Date.parse(order.createdAt) + CANCEL_WINDOW_MS).toISOString())} (24 timmar från köpet). Skrev kunden senare: ordern kan inte avbrytas, men returneras när paketet har kommit fram.`;
}

export function describeOrder(ctx: OrderContext): { lines: string[]; refs: string[] } {
  const lines: string[] = [];
  const refs = [displayOrderNumber(ctx.orderNumber), ctx.orderNumber, ctx.trackingPageUrl];
  lines.push(`Order ${displayOrderNumber(ctx.orderNumber)}, lagd ${formatDate(ctx.createdAt)}.`);
  lines.push(`Betalning: ${financialText(ctx)}. Ordervärde ${formatSek(ctx.total)} (varav frakt ${formatSek(ctx.shipping)}).`);
  if (ctx.cancelledAt) lines.push(`Ordern är avbruten (${formatDate(ctx.cancelledAt)}).`);
  const cancel = cancellationLine({ createdAt: ctx.createdAt, cancelledAt: ctx.cancelledAt, shipped: ctx.shipments.length > 0 });
  if (cancel) lines.push(cancel);
  if (isOldOrder(ctx.orderNumber)) lines.push(OLD_ORDER_LINE);
  lines.push("Artiklar:");
  for (const row of ctx.itemRows) {
    const parts = [`${row.quantity} st ${row.title}`];
    if (row.fulfilled >= row.quantity) parts.push("skickad");
    else if (row.fulfilled > 0) parts.push(`${row.fulfilled} av ${row.quantity} skickade`);
    else parts.push("inte skickad ännu");
    if (row.refunded > 0) parts.push(`${row.refunded} återbetald`);
    lines.push(`- ${parts.join(", ")}`);
  }
  if (!ctx.shipments.length) lines.push("Inga paket har skickats ännu.");
  ctx.shipments.forEach((s, i) => {
    const what = s.items.map((it) => `${it.qty} st ${it.title}${it.variantTitle ? ` (${it.variantTitle})` : ""}`).join(", ");
    const bits = [`Paket ${i + 1}${s.shippedAt ? ` skickat ${formatDate(s.shippedAt)}` : ""}`];
    if (s.carrier) bits.push(`transportör ${s.carrier}`);
    if (s.trackingNumber) {
      bits.push(`spårningsnummer ${s.trackingNumber}`);
      refs.push(s.trackingNumber);
    }
    const st = s.deliveredAt ? `levererat ${formatDate(s.deliveredAt)}` : carrierStatusText(s.carrierStatus);
    if (st) bits.push(`status: ${st}`);
    if (s.lastEventText) bits.push(`senaste händelse${s.lastEventAt ? ` ${formatDate(s.lastEventAt)}` : ""}: ${s.lastEventText}`);
    if (s.trackingNumber && !s.deliveredAt) bits.push(s.trackingCheckedAt ? `spårningen hämtad från transportören ${formatDateTime(s.trackingCheckedAt)}` : "spårningen har inte kunnat hämtas från transportören ännu");
    if (what) bits.push(`innehåll: ${what}`);
    lines.push(`- ${bits.join("; ")}.`);
  });
  if (ctx.shipments.length) lines.push(`Kundens spårningssida: ${ctx.trackingPageUrl}`);
  for (const r of ctx.refunds) lines.push(`Återbetalning ${formatSek(r.amount)} genomförd ${formatDate(r.createdAt)}.`);
  for (const r of ctx.returns) lines.push(`Returärende från ${formatDate(r.createdAt)}: status ${r.status}.`);
  return { lines, refs };
}

export async function gatherFacts(conv: { id: string; order_id: string | null; identity_verified: boolean; customer_email: string; customer_id: string | null; customer_name: string | null }): Promise<GatheredFacts> {
  const lines: string[] = [];
  const refs: string[] = [siteUrl()];
  const today = stockholmDateKey(new Date());
  lines.push(`Dagens datum: ${formatDate(new Date().toISOString())} (${today}).`);
  const firstName = (conv.customer_name ?? "").trim().split(/\s+/)[0] || null;
  if (firstName) lines.push(`Kundens förnamn: ${firstName}`);

  // Another address than the order's: the owner's rule is that we find the order ourselves
  // (order number, phone, name, a typo in the address ...) and never ask the customer for it.
  let orderEmail = conv.customer_email;
  let orderId = conv.order_id;
  if (!conv.identity_verified) {
    const match = await matchConversationOrder(conv.id).catch(() => null);
    if (!match) {
      lines.push(
        "IDENTITET: Ingen order hittades. Kunden skriver från en adress som ingen order är lagd med, och ordern gick inte att hitta på ordernummer, telefonnummer, namn eller e-postadress i mejlet. Lämna inga uppgifter om någon order. Be aldrig kunden skriva från en annan e-postadress och fråga aldrig vilken e-postadress kunden handlade med. Svara på det som går att svara på, säg att vi tittar på beställningen och återkommer, och skriv i owner_action att ägaren behöver leta upp kundens order."
      );
      return { text: lines.join("\n"), identityVerified: false, orderId: null, allowedRefs: refs };
    }
    orderEmail = match.orderEmail;
    orderId = match.orderId;
    lines.push(
      `IDENTITET: Ordern hittades via ${ORDER_MATCH_LABEL[match.via]}. Kunden skriver från en annan adress än den på ordern. Svara om ordern som vanligt, men skriv aldrig ut e-postadress, leveransadress, telefonnummer eller betalningsuppgifter, och be aldrig kunden skriva från en annan adress.`
    );
  } else lines.push("IDENTITET: Verifierad (kunden skriver från e-postadressen på ordern).");
  if (orderId) {
    const ctx = await loadOrderContext(orderId);
    if (ctx) {
      lines.push("", "ORDER SOM ÄRENDET GÄLLER:");
      const d = describeOrder(ctx);
      lines.push(...d.lines);
      refs.push(...d.refs);
      const [dt, est] = await Promise.all([deliveryTimeLines(ctx).catch(() => [] as string[]), orderEstimateLines(ctx.id).catch(() => [] as string[])]);
      if (est.length) lines.push("", ...est);
      if (dt.length) lines.push("", ...dt);
    } else orderId = null;
  }

  // Other recent orders by the same address -- numbers and status only.
  const { data: others } = await supabaseService
    .from("orders")
    .select("id, order_number, created_at, fulfillment_status, financial_status, cancelled_at")
    .ilike("email", orderEmail)
    .is("hidden_at", null)
    .order("created_at", { ascending: false })
    .limit(6);
  const rest = (others ?? []).filter((o) => o.id !== orderId).slice(0, 5);
  if (rest.length) {
    lines.push("", "KUNDENS ANDRA ORDRAR (endast översikt):");
    for (const o of rest) {
      const st = o.cancelled_at ? "avbruten" : o.fulfillment_status === "fulfilled" ? "skickad" : o.fulfillment_status === "partial" ? "delvis skickad" : "inte skickad";
      lines.push(`- ${displayOrderNumber(o.order_number)} lagd ${formatDate(o.created_at)}, ${st}`);
      refs.push(displayOrderNumber(o.order_number), String(o.order_number));
    }
  }

  // Open support cases (returns/complaints) linked to this conversation or order.
  const caseQuery = supabaseService.from("support_cases").select("reference, kind, status, created_at, return_deadline").order("created_at", { ascending: false }).limit(3);
  const { data: cases } = orderId ? await caseQuery.or(`conversation_id.eq.${conv.id},order_id.eq.${orderId}`) : await caseQuery.eq("conversation_id", conv.id);
  if (cases?.length) {
    lines.push("", "ÄRENDEN:");
    for (const c of cases) {
      const kind = c.kind === "return" ? "Retur" : c.kind === "complaint" ? "Reklamation" : "Ärende";
      lines.push(`- ${kind} ${c.reference}: ${CASE_STATUSES[c.status] ?? c.status}${c.return_deadline ? `, skicka returen senast ${formatDate(c.return_deadline)}` : ""}.`);
      refs.push(c.reference);
    }
  }
  return { text: lines.join("\n"), identityVerified: true, orderId, allowedRefs: refs };
}

/** Store policies and the editable knowledge base: the only source for general answers. */
export async function loadKnowledge(): Promise<string> {
  const [{ data: entries }, { data: pages }] = await Promise.all([
    supabaseService.from("knowledge_base_entries").select("kind, title, content").eq("active", true).order("position").order("title"),
    supabaseService.from("content_pages").select("handle, type, title, body_html, faq_items").in("handle", ["kopvillkor", "frakt-och-retur", "vanliga-fragor", "ringstorlek"]),
  ]);
  const parts: string[] = [];
  for (const e of entries ?? []) parts.push(`### ${e.title}\n${String(e.content ?? "").trim()}`);
  for (const p of pages ?? []) {
    const body = p.type === "faq" ? ((p.faq_items ?? []) as Array<{ q: string; a: string }>).map((i) => `F: ${i.q}\nS: ${htmlToText(i.a)}`).join("\n\n") : htmlToText(p.body_html ?? "");
    parts.push(`### ${p.title} (${siteUrl()}/pages/${p.handle})\n${body.replace(/\n{3,}/g, "\n\n").trim()}`);
  }
  return parts.join("\n\n").slice(0, 60_000);
}
