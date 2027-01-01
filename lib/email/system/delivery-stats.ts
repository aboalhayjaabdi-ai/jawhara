import { supabaseService } from "@/lib/supabase/service-client";
import { buildEstimateModel, type EstimateModel } from "@/lib/tracking/delivery-estimate";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/delivery-stats.ts must never be imported into client code");
}

/**
 * Delivery statistics over every order in the system, recomputed once a day by the e-mail worker
 * (stored in delivery_stats). All durations are calendar days. The timing of the delivery e-mails
 * (deliveryTiming) comes from here, per category, instead of fixed intervals.
 */

const DAY = 86_400_000;
const MIN_SAMPLE = 10;
const BAG_COLLECTION = "vaskor-och-tillbehor";
const JEWELRY_COLLECTION = "alla-smycken";

export type Dist = { n: number; avg: number | null; median: number | null; p90: number | null; min: number | null; max: number | null };
export type Segment = {
  orders: number;
  orderToShipped: Dist;
  shippedToFirstScan: Dist;
  gapBetweenUpdates: Dist;
  /** The longest wait between two carrier updates, per parcel. */
  longestGap: Dist;
  shippedToDelivered: Dist;
  orderToDelivered: Dist;
};
export type DeliveryStats = {
  computedAt: string;
  totals: { orders: number; shipped: number; delivered: number; excluded: Record<string, number> };
  overall: Segment;
  byCategory: Record<string, Segment>;
  byCarrier: Record<string, Segment>;
  byProduct: Record<string, Segment>;
  pickupToCollected: Dist;
  /** Expected delivery on the tracking page (lib/tracking/delivery-estimate.ts). */
  estimateModel?: EstimateModel;
};

function dist(values: number[]): Dist {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return { n: 0, avg: null, median: null, p90: null, min: null, max: null };
  const q = (p: number) => {
    const i = (v.length - 1) * p;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    return v[lo] + (v[hi] - v[lo]) * (i - lo);
  };
  const r = (x: number) => Math.round(x * 10) / 10;
  return { n: v.length, avg: r(v.reduce((a, b) => a + b, 0) / v.length), median: r(q(0.5)), p90: r(q(0.9)), min: r(v[0]), max: r(v[v.length - 1]) };
}

async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

type Ev = { timestamp: string; status: string };
type OrderFacts = {
  category: string;
  carrier: string;
  products: string[];
  orderToShipped: number | null;
  firstScans: number[];
  gaps: number[];
  longestGaps: number[];
  shippedToDelivered: number[];
  orderToDelivered: number | null;
};

export async function computeDeliveryStats(): Promise<DeliveryStats> {
  const [orders, fulfillments, caches, items, bagRows, jewelryRows, products] = await Promise.all([
    all<any>((a, b) => supabaseService.from("orders").select("id, created_at, cancelled_at, is_test_order, hidden_at, financial_status, fulfillment_status").order("created_at").range(a, b)),
    all<any>((a, b) => supabaseService.from("fulfillments").select("id, order_id, tracking_number, tracking_company, shipped_at, created_at, status").order("created_at").range(a, b)),
    all<any>((a, b) => supabaseService.from("tracking_cache").select("fulfillment_id, events").range(a, b)),
    all<any>((a, b) => supabaseService.from("order_items").select("order_id, product_id, title").range(a, b)),
    supabaseService.from("collection_products").select("product_id, collections!inner(handle)").eq("collections.handle", BAG_COLLECTION).limit(5000),
    supabaseService.from("collection_products").select("product_id, collections!inner(handle)").eq("collections.handle", JEWELRY_COLLECTION).limit(5000),
    all<any>((a, b) => supabaseService.from("products").select("id, title").range(a, b)),
  ]);
  const liveOrders = new Set(orders.filter((o) => !o.is_test_order && !o.cancelled_at).map((o) => o.id));
  const bags = new Set(((bagRows.data ?? []) as any[]).map((r) => r.product_id));
  const jewelry = new Set(((jewelryRows.data ?? []) as any[]).map((r) => r.product_id));
  const productTitle = new Map(products.map((p) => [p.id, p.title]));
  const eventsBy = new Map<string, Ev[]>(caches.map((c) => [c.fulfillment_id, ((c.events ?? []) as Ev[]).filter((e) => e?.timestamp).sort((a, b) => a.timestamp.localeCompare(b.timestamp))]));
  const fulfillmentsBy = new Map<string, any[]>();
  for (const f of fulfillments) {
    if ((f.status ?? "").toLowerCase() === "cancelled") continue;
    if (!fulfillmentsBy.has(f.order_id)) fulfillmentsBy.set(f.order_id, []);
    fulfillmentsBy.get(f.order_id)!.push(f);
  }
  const itemsBy = new Map<string, any[]>();
  for (const i of items) {
    if (!itemsBy.has(i.order_id)) itemsBy.set(i.order_id, []);
    itemsBy.get(i.order_id)!.push(i);
  }

  const excluded: Record<string, number> = {};
  const skip = (reason: string) => (excluded[reason] = (excluded[reason] ?? 0) + 1);
  const facts: OrderFacts[] = [];
  const pickup: number[] = [];
  let shippedCount = 0;
  let deliveredCount = 0;

  for (const o of orders) {
    if (o.is_test_order) { skip("Testorder"); continue; }
    if (o.cancelled_at) { skip("Avbruten"); continue; }
    if (o.hidden_at) { skip("Dold i admin"); continue; }
    const fs = (o.financial_status ?? "").toLowerCase();
    if (fs === "refunded") { skip("Helt återbetald"); continue; }
    if (!["paid", "partially_refunded"].includes(fs)) { skip("Inte betald"); continue; }
    const its = itemsBy.get(o.id) ?? [];
    const pids = its.map((i) => i.product_id).filter(Boolean);
    const category = pids.some((p) => bags.has(p)) ? "Väskor" : pids.some((p) => jewelry.has(p)) ? "Smycken" : "Övrigt";
    const fl = fulfillmentsBy.get(o.id) ?? [];
    if (!fl.length) { skip("Inte skickad ännu"); continue; }
    shippedCount += 1;
    const ordered = new Date(o.created_at).getTime();
    const shippedTimes = fl.map((f) => new Date(f.shipped_at ?? f.created_at).getTime());
    const fact: OrderFacts = {
      category,
      carrier: fl[0].tracking_company || "Okänd",
      products: Array.from(new Set(pids)),
      orderToShipped: Math.max(0, (Math.min(...shippedTimes) - ordered) / DAY),
      firstScans: [],
      gaps: [],
      longestGaps: [],
      shippedToDelivered: [],
      orderToDelivered: null,
    };
    let allDelivered = (o.fulfillment_status ?? "").toLowerCase() === "fulfilled";
    let lastDelivered = 0;
    let anyEvents = false;
    for (const f of fl) {
      const shipped = new Date(f.shipped_at ?? f.created_at).getTime();
      const ev = eventsBy.get(f.id) ?? [];
      if (ev.length) anyEvents = true;
      const scan = ev.find((e) => !/^InfoReceived/.test(e.status));
      if (scan) fact.firstScans.push(Math.max(0, (new Date(scan.timestamp).getTime() - shipped) / DAY));
      const ts = Array.from(new Set(ev.map((e) => new Date(e.timestamp).getTime()))).sort((a, b) => a - b);
      let longest = 0;
      for (let i = 1; i < ts.length; i++) {
        fact.gaps.push((ts[i] - ts[i - 1]) / DAY);
        longest = Math.max(longest, (ts[i] - ts[i - 1]) / DAY);
      }
      if (ts.length > 1) fact.longestGaps.push(longest);
      const delivered = ev.find((e) => /^Delivered/.test(e.status));
      const ready = ev.find((e) => /^AvailableForPickup/.test(e.status));
      if (delivered) {
        const d = new Date(delivered.timestamp).getTime();
        fact.shippedToDelivered.push(Math.max(0, (d - shipped) / DAY));
        lastDelivered = Math.max(lastDelivered, d);
        if (ready) pickup.push(Math.max(0, (d - new Date(ready.timestamp).getTime()) / DAY));
      } else allDelivered = false;
    }
    if (allDelivered && lastDelivered) {
      fact.orderToDelivered = (lastDelivered - ordered) / DAY;
      deliveredCount += 1;
    } else if (!fl.some((f) => f.tracking_number)) skip("Saknar spårningsnummer (ingår bara i tid till skickat)");
    else if (!anyEvents) skip("Ingen spårningsdata från transportören (ingår bara i tid till skickat)");
    else if (Date.now() - Math.max(...shippedTimes) < 45 * DAY) skip("Fortfarande på väg (ingår i tiderna fram till nu)");
    else skip("Leverans aldrig bekräftad i spårningen (ingår delvis)");
    facts.push(fact);
  }

  const segment = (list: OrderFacts[]): Segment => ({
    orders: list.length,
    orderToShipped: dist(list.map((f) => f.orderToShipped ?? NaN)),
    shippedToFirstScan: dist(list.flatMap((f) => f.firstScans)),
    gapBetweenUpdates: dist(list.flatMap((f) => f.gaps)),
    longestGap: dist(list.flatMap((f) => f.longestGaps)),
    shippedToDelivered: dist(list.flatMap((f) => f.shippedToDelivered)),
    orderToDelivered: dist(list.map((f) => f.orderToDelivered ?? NaN)),
  });
  const group = (key: (f: OrderFacts) => string[], minDelivered = MIN_SAMPLE) => {
    const m = new Map<string, OrderFacts[]>();
    for (const f of facts) for (const k of key(f)) (m.get(k) ?? m.set(k, []).get(k)!).push(f);
    const out: Record<string, Segment> = {};
    for (const [k, list] of m) {
      const s = segment(list);
      if (s.orderToDelivered.n >= minDelivered) out[k] = s;
    }
    return out;
  };

  return {
    computedAt: new Date().toISOString(),
    totals: { orders: orders.length, shipped: shippedCount, delivered: deliveredCount, excluded },
    overall: segment(facts),
    byCategory: group((f) => [f.category], 1),
    byCarrier: group((f) => [f.carrier], 1),
    byProduct: group((f) => f.products.map((p) => productTitle.get(p) ?? p)),
    pickupToCollected: dist(pickup),
    estimateModel: buildEstimateModel(
      fulfillments
        .filter((f) => f.tracking_number && (f.status ?? "").toLowerCase() !== "cancelled" && liveOrders.has(f.order_id))
        .map((f) => ({ trackingNumber: f.tracking_number, company: f.tracking_company, shippedAt: f.shipped_at ?? f.created_at, events: eventsBy.get(f.id) ?? [] }))
    ),
  };
}

function stockholmDay(d = new Date()): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
}

let cache: { at: number; stats: DeliveryStats | null } | null = null;

/** Latest stored statistics (cached for 10 minutes). */
export async function getDeliveryStats(): Promise<DeliveryStats | null> {
  if (cache && Date.now() - cache.at < 600_000) return cache.stats;
  const { data } = await supabaseService.from("delivery_stats").select("data").order("day", { ascending: false }).limit(1).maybeSingle();
  cache = { at: Date.now(), stats: (data?.data as DeliveryStats) ?? null };
  return cache.stats;
}

/** Recomputes once per Stockholm day (called from the e-mail worker). Returns true when it ran. */
export async function refreshDeliveryStatsDaily(): Promise<boolean> {
  const day = stockholmDay();
  const { data } = await supabaseService.from("delivery_stats").select("day").eq("day", day).maybeSingle();
  if (data) return false;
  const stats = await computeDeliveryStats();
  const { error } = await supabaseService.from("delivery_stats").upsert({ day, computed_at: stats.computedAt, data: stats }, { onConflict: "day" });
  if (error) throw new Error(error.message);
  cache = { at: Date.now(), stats };
  return true;
}

export type DeliveryTiming = {
  /** Not shipped after this many days: "Beställningen behandlas" (typical handling time). */
  processingAfterDays: number;
  /** Not shipped after this: "Beställningen tar längre tid" (slower than 9 of 10 orders). */
  delayedAfterDays: number;
  /** Shipped, not delivered: "Ditt paket är på väg" halfway through the typical transit. */
  midTransitAfterDays: number;
  /** Shipped, not delivered after this: slower than 9 of 10 parcels, tracking is re-checked. */
  lateAfterShippedDays: number;
  /** No new tracking event for this long: longer than the longest wait of 9 of 10 parcels. */
  stalledGapDays: number;
  /** No delivery confirmed by tracking after this long from order: "Har du fått ditt paket?". */
  deliveryCheckAfterDays: number;
  /** Not collected from the pickup point after the typical time it takes. */
  pickupReminderDays: number;
  source: string;
};

// Used until enough orders are delivered (calendar days, from the December 2026 analysis).
const FALLBACK: DeliveryTiming = { processingAfterDays: 7, delayedAfterDays: 14, midTransitAfterDays: 6, lateAfterShippedDays: 17, stalledGapDays: 5, deliveryCheckAfterDays: 32, pickupReminderDays: 3, source: "reservvärden" };

/** E-mail timing for an order of the given category ("Väskor", "Smycken", "Övrigt"). */
export async function deliveryTiming(category?: string | null): Promise<DeliveryTiming> {
  const stats = await getDeliveryStats().catch(() => null);
  if (!stats) return FALLBACK;
  const seg = (category && stats.byCategory[category]?.orderToDelivered.n >= MIN_SAMPLE ? stats.byCategory[category] : null) ?? stats.overall;
  const name = seg === stats.overall ? "alla ordrar" : category!;
  const pick = (d: Dist, k: "median" | "p90", fb: number) => (d.n >= MIN_SAMPLE && d[k] != null ? d[k]! : fb);
  const ceil = (x: number) => Math.max(1, Math.ceil(x));
  return {
    processingAfterDays: ceil(pick(seg.orderToShipped, "median", FALLBACK.processingAfterDays)),
    delayedAfterDays: ceil(pick(seg.orderToShipped, "p90", FALLBACK.delayedAfterDays)),
    midTransitAfterDays: ceil(pick(seg.shippedToDelivered, "median", FALLBACK.midTransitAfterDays * 2) / 2),
    lateAfterShippedDays: ceil(pick(seg.shippedToDelivered, "p90", FALLBACK.lateAfterShippedDays)),
    stalledGapDays: ceil(pick(stats.overall.longestGap ?? stats.overall.gapBetweenUpdates, "p90", FALLBACK.stalledGapDays)),
    deliveryCheckAfterDays: ceil(pick(seg.orderToDelivered, "p90", FALLBACK.deliveryCheckAfterDays)),
    pickupReminderDays: ceil(pick(stats.pickupToCollected, "median", FALLBACK.pickupReminderDays)),
    source: `leveransstatistik ${stats.computedAt.slice(0, 10)} (${name})`,
  };
}

/** The category an order's statistics come from: "Väskor" if it has a bag, else "Smycken"/"Övrigt". */
export async function orderCategory(orderId: string): Promise<string> {
  const { data: its } = await supabaseService.from("order_items").select("product_id").eq("order_id", orderId);
  const pids = ((its ?? []) as any[]).map((i) => i.product_id).filter(Boolean);
  if (!pids.length) return "Övrigt";
  const { data } = await supabaseService.from("collection_products").select("product_id, collections!inner(handle)").in("product_id", pids).in("collections.handle", [BAG_COLLECTION, JEWELRY_COLLECTION]);
  const handles = new Set(((data ?? []) as any[]).map((r) => r.collections?.handle));
  return handles.has(BAG_COLLECTION) ? "Väskor" : handles.has(JEWELRY_COLLECTION) ? "Smycken" : "Övrigt";
}
