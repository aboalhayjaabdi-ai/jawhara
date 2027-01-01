import { supabaseService } from "@/lib/supabase/service-client";
import { formatDate } from "./format";
import { addBusinessDays } from "./business-days";

export { addBusinessDays };

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/delivery-times.ts must never be imported into client code");
}

/**
 * Delivery times per product (admin: E-post -> Inställningar -> Leveranstider). The most specific
 * rule wins: product, then collection (the first in the admin's order), then the default.
 * Days are business days (Mon–Fri). Handling = order to shipped, transit = shipped to delivered.
 */

export type DeliveryRule = {
  id: string;
  scope: "default" | "collection" | "product";
  collection_id: string | null;
  product_id: string | null;
  handling_min: number;
  handling_max: number;
  transit_min: number;
  transit_max: number;
  note: string | null;
  position: number;
};

export type DeliveryTime = { handlingMin: number; handlingMax: number; transitMin: number; transitMax: number; source: string };

export async function loadDeliveryRules(): Promise<DeliveryRule[]> {
  const { data } = await supabaseService.from("delivery_time_rules").select("*").order("position").order("updated_at");
  return (data ?? []) as DeliveryRule[];
}

/** Delivery time for each product id (null product ids get the default). */
export async function deliveryTimesFor(productIds: Array<string | null>, rules?: DeliveryRule[]): Promise<Map<string | null, DeliveryTime | null>> {
  const all = rules ?? (await loadDeliveryRules());
  const ids = Array.from(new Set(productIds.filter((x): x is string => !!x)));
  const collectionRules = all.filter((r) => r.scope === "collection");
  const membership = new Map<string, Set<string>>();
  if (ids.length && collectionRules.length) {
    const { data } = await supabaseService.from("collection_products").select("product_id, collection_id").in("product_id", ids).in("collection_id", collectionRules.map((r) => r.collection_id!));
    for (const row of (data ?? []) as Array<{ product_id: string; collection_id: string }>) {
      if (!membership.has(row.product_id)) membership.set(row.product_id, new Set());
      membership.get(row.product_id)!.add(row.collection_id);
    }
  }
  const names = new Map<string, string>();
  if (collectionRules.length) {
    const { data } = await supabaseService.from("collections").select("id, title").in("id", collectionRules.map((r) => r.collection_id!));
    for (const c of (data ?? []) as Array<{ id: string; title: string }>) names.set(c.id, c.title);
  }
  const def = all.find((r) => r.scope === "default") ?? null;
  const toTime = (r: DeliveryRule, source: string): DeliveryTime => ({ handlingMin: r.handling_min, handlingMax: r.handling_max, transitMin: r.transit_min, transitMax: r.transit_max, source });
  const out = new Map<string | null, DeliveryTime | null>();
  for (const pid of [...ids, null]) {
    const own = pid ? all.find((r) => r.scope === "product" && r.product_id === pid) : null;
    const coll = pid ? collectionRules.find((r) => membership.get(pid)?.has(r.collection_id!)) : null;
    out.set(pid, own ? toTime(own, "produktens egen leveranstid") : coll ? toTime(coll, `kollektionen ${names.get(coll.collection_id!) ?? ""}`.trim()) : def ? toTime(def, "standardleveranstid") : null);
  }
  return out;
}

const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);

export function describeDeliveryTime(t: DeliveryTime): string {
  return `hanteringstid ${range(t.handlingMin, t.handlingMax)} arbetsdagar, därefter leveranstid ${range(t.transitMin, t.transitMax)} arbetsdagar`;
}

type OrderLike = {
  createdAt: string;
  cancelledAt: string | null;
  itemRows: Array<{ id: string; title: string; quantity: number; refunded: number; productId: string | null }>;
  shipments: Array<{ shippedAt: string | null; deliveredAt: string | null; carrierStatus: string | null; itemIds: string[] }>;
};

/** Lines for Claude's facts: delivery time per product and the expected delivery window. */
export async function deliveryTimeLines(ctx: OrderLike, now = new Date()): Promise<string[]> {
  if (ctx.cancelledAt) return [];
  const rows = ctx.itemRows.filter((r) => r.quantity - r.refunded > 0);
  if (!rows.length) return [];
  const times = await deliveryTimesFor(rows.map((r) => r.productId));
  const lines = ["LEVERANSTIDER (från butikens inställningar, uppskattningar och inte garantier):"];
  const ordered = new Date(ctx.createdAt);
  let latestMax: Date | undefined;
  for (const r of rows) {
    const t = times.get(r.productId) ?? times.get(null) ?? null;
    if (!t) continue;
    const shipment = ctx.shipments.find((s) => s.itemIds.includes(r.id));
    const delivered = !!(shipment?.deliveredAt || shipment?.carrierStatus === "Delivered");
    let min: Date;
    let max: Date;
    if (shipment?.shippedAt) {
      min = addBusinessDays(new Date(shipment.shippedAt), t.transitMin);
      max = addBusinessDays(new Date(shipment.shippedAt), t.transitMax);
    } else {
      min = addBusinessDays(ordered, t.handlingMin + t.transitMin);
      max = addBusinessDays(ordered, t.handlingMax + t.transitMax);
    }
    // A window that has already passed is not given to the AI: it would only end up in the reply.
    const state = delivered ? "levererad" : shipment?.shippedAt ? (now > max ? "skickad och på väg" : `skickad, beräknas fram ${formatDate(min)}–${formatDate(max)}`) : `inte skickad, beräknas fram ${formatDate(min)}–${formatDate(max)} (senast skickad ${formatDate(addBusinessDays(ordered, t.handlingMax))})`;
    lines.push(`- ${r.title}: ${describeDeliveryTime(t)} (${t.source}); ${state}.`);
    if (!delivered) {
      if (!latestMax || max.getTime() > latestMax.getTime()) latestMax = max;
    }
  }
  if (latestMax && now > latestMax) lines.push(`INTERNT, skriv aldrig om detta till kunden: leveransen tar längre tid än butikens angivna leveranstid (${formatDate(latestMax)}). Svara positivt att paketet är på väg och fyll i owner_action så att ägaren kan följa upp.`);
  return lines.length > 1 ? lines : [];
}
