import { supabaseService } from "@/lib/supabase/service-client";

if (typeof window !== "undefined") {
  throw new Error("lib/tracking/delivery-estimate.ts must never be imported into client code");
}

/**
 * Expected delivery for a parcel on the tracking page, from our own delivered parcels.
 *
 * Every parcel passes the same steps (stage 0-7 below). For each carrier (4PX, China Post "ZS",
 * YunExpress) we know, per step, how many days it took from that step to the delivery. A parcel is
 * placed at the furthest step it has reached; the estimate is the 10th to 90th percentile of the
 * remaining time among delivered parcels that were still undelivered after as long a wait as this
 * one has had. In a backtest on 307 delivered parcels (December 2026) the window held the real
 * delivery day 89 % of the time, about 6 days wide on average and narrower later in the journey.
 * Too few comparable parcels (for example one already slower than nearly all): no estimate.
 */

export type TrackingEventLike = { timestamp: string; status: string; location?: string | null; description?: string | null };
export type DeliveryEstimate = { from: string; to: string };
/** Days from each stage to the delivery, per carrier group, sorted ascending. */
export type EstimateModel = Record<string, Record<string, number[]>>;

const DAY = 86_400_000;
const LOW = 0.1;
const HIGH = 0.9;
const MIN_COMPARABLE = 10;
const MIN_GROUP = 20;
const ALL = "alla";

/**
 * 0 shipped / pre-advice, 1 picked up in China, 2 left China (airline, export customs), 3 arrived in
 * Europe, 4 import customs cleared, 5 with the Swedish carrier, 6 out for delivery / at the service
 * point, 7 delivered.
 */
export function eventStage(e: TrackingEventLike): number {
  const st = e.status ?? "";
  const t = (e.description ?? "").toUpperCase();
  const loc = (e.location ?? "").toUpperCase().trim();
  if (st.startsWith("Delivered")) return 7;
  if (st.startsWith("OutForDelivery") || st.startsWith("AvailableForPickup") || /HAS BEEN LOADED|FÖRBEREDS FÖR LEVERANS|出门投递|PÅ VÄG TILL OMBUD|LEVERERATS TILL OMBUD|PAKETSKÅP/.test(t)) return 6;
  if (st.startsWith("InfoReceived") || t.includes("VI HAR FÅTT EN BESTÄLLNING")) return 0;
  if (/COUNTRY OF DESTINATION|UNDER TRANSPORTATION|ANKOMMIT TILL VÅR TERMINAL|SORTING CENTER|处理中心【SE|目的地转运/.test(t) || /,\s*SE$|^SE,/.test(loc)) return 5;
  if (/RELEASED FROM CUSTOMS|目的国清关完成|CLEARANCE AGENT RECEIVED/.test(t)) return 4;
  if (/ARRIVAL TO THE DESTINATION AIRPORT|抵达/.test(t)) return 3;
  if (/HAND OVER TO AIRLINE|DEPARTURE FROM THE ORIGINAL AIRPORT|出口清关完成|启运/.test(t)) return 2;
  return 1;
}

/** When the parcel first reached each stage (a skipped stage takes the time of the next one). */
export function stageTimes(shippedAt: string, events: TrackingEventLike[]): Map<number, number> {
  const first = new Map<number, number>();
  for (const e of events) {
    const t = Date.parse(e.timestamp);
    if (!Number.isFinite(t)) continue;
    const s = eventStage(e);
    if (s > 0 && (!first.has(s) || t < first.get(s)!)) first.set(s, t);
  }
  const out = new Map<number, number>([[0, Date.parse(shippedAt)]]);
  for (let k = 1; k <= 7; k++) {
    const later = [...first.entries()].filter(([s]) => s >= k).map(([, t]) => t);
    if (later.length) out.set(k, first.get(k) ?? Math.min(...later));
  }
  return out;
}

export function carrierGroup(trackingNumber: string | null, company: string | null): string {
  const tn = (trackingNumber ?? "").toUpperCase().replace(/\s/g, "");
  if (tn.startsWith("4P")) return "4PX";
  if (tn.startsWith("ZS")) return "ZS";
  if (tn.startsWith("YT")) return "YT";
  return (company ?? "").trim() || "övrigt";
}

export function buildEstimateModel(parcels: Array<{ trackingNumber: string | null; company: string | null; shippedAt: string; events: TrackingEventLike[] }>): EstimateModel {
  const model: EstimateModel = {};
  const add = (g: string, s: number, days: number) => ((model[g] ??= {})[String(s)] ??= []).push(Math.round(days * 100) / 100);
  for (const p of parcels) {
    const times = stageTimes(p.shippedAt, p.events);
    const delivered = times.get(7);
    if (!delivered) continue;
    const g = carrierGroup(p.trackingNumber, p.company);
    for (let s = 0; s < 7; s++) {
      const t = times.get(s);
      if (t == null || t > delivered) continue;
      const days = (delivered - t) / DAY;
      add(g, s, days);
      add(ALL, s, days);
    }
  }
  for (const g of Object.values(model)) for (const k of Object.keys(g)) g[k].sort((a, b) => a - b);
  return model;
}

function stockholmDay(ms: number): string {
  return new Date(ms).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
}

export function estimateDelivery(model: EstimateModel, p: { trackingNumber: string | null; company: string | null; shippedAt: string; events: TrackingEventLike[] }, now = Date.now()): DeliveryEstimate | null {
  const latest = [...p.events].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
  // Delivered, waiting at the service point, or a problem: nothing to estimate.
  if (latest && /^(Delivered|AvailableForPickup|DeliveryFailure|Exception|Expired)/.test(latest.status ?? "")) return null;
  if (p.events.some((e) => (e.status ?? "").startsWith("Delivered"))) return null;
  const g = carrierGroup(p.trackingNumber, p.company);
  const byStage = model[g] && Object.values(model[g]).some((v) => v.length >= MIN_GROUP) ? model[g] : model[ALL];
  if (!byStage) return null;
  const times = stageTimes(p.shippedAt, p.events);
  const reached = Math.max(...[...times.entries()].filter(([s, t]) => s < 7 && t <= now).map(([s]) => s), 0);
  for (let s = reached; s >= 0; s--) {
    const at = times.get(s);
    const days = byStage[String(s)];
    if (at == null || !days) continue;
    const waited = (now - at) / DAY;
    const still = days.filter((d) => d > waited);
    if (still.length < MIN_COMPARABLE) continue;
    const q = (x: number) => still[Math.round((still.length - 1) * x)];
    const from = Math.max(now, at + q(LOW) * DAY);
    const to = Math.max(from, at + q(HIGH) * DAY);
    return { from: stockholmDay(from), to: stockholmDay(to) };
  }
  return null;
}

/** Every delivered parcel's tracking, for buildEstimateModel. */
export async function computeEstimateModel(): Promise<EstimateModel> {
  const parcels: Array<{ trackingNumber: string | null; company: string | null; shippedAt: string; events: TrackingEventLike[] }> = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabaseService
      .from("fulfillments")
      .select("tracking_number, tracking_company, shipped_at, created_at, status, orders!inner(is_test_order, cancelled_at), tracking_cache!inner(events)")
      .not("tracking_number", "is", null)
      .is("orders.cancelled_at", null)
      .order("created_at")
      .range(from, from + 499);
    if (error) throw new Error(error.message);
    for (const f of (data ?? []) as any[]) {
      if (f.orders?.is_test_order || (f.status ?? "").toLowerCase() === "cancelled") continue;
      const cache = Array.isArray(f.tracking_cache) ? f.tracking_cache[0] : f.tracking_cache;
      parcels.push({ trackingNumber: f.tracking_number, company: f.tracking_company, shippedAt: f.shipped_at ?? f.created_at, events: (cache?.events ?? []) as TrackingEventLike[] });
    }
    if (!data || data.length < 500) break;
  }
  return buildEstimateModel(parcels);
}

let cached: { at: number; model: EstimateModel } | null = null;

/** The model from the daily delivery statistics; computed here (and kept 6 hours) until they have it. */
export async function getEstimateModel(): Promise<EstimateModel | null> {
  if (cached && Date.now() - cached.at < 6 * 3_600_000) return cached.model;
  const { getDeliveryStats } = await import("@/lib/email/system/delivery-stats");
  const stats = await getDeliveryStats().catch(() => null);
  const model = (stats as any)?.estimateModel as EstimateModel | undefined;
  if (model && Object.keys(model).length) {
    cached = { at: Date.now(), model };
    return model;
  }
  const fresh = await computeEstimateModel().catch(() => null);
  if (fresh) cached = { at: Date.now(), model: fresh };
  return fresh;
}

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];

/** "28–31 december", "30 december – 2 januari" or "28 december". */
export function formatEstimate(e: DeliveryEstimate): string {
  const [, fm, fd] = e.from.split("-").map(Number);
  const [, tm, td] = e.to.split("-").map(Number);
  if (e.from === e.to) return `${fd} ${MONTHS[fm - 1]}`;
  if (fm === tm) return `${fd}–${td} ${MONTHS[tm - 1]}`;
  return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]}`;
}

/** Lines for the AI's facts: the same expected delivery the customer sees on the tracking page. */
export async function orderEstimateLines(orderId: string): Promise<string[]> {
  const [{ data }, model] = await Promise.all([
    supabaseService.from("fulfillments").select("id, status, tracking_number, tracking_company, shipped_at, created_at, tracking_cache(events)").eq("order_id", orderId).not("tracking_number", "is", null).order("created_at"),
    getEstimateModel().catch(() => null),
  ]);
  if (!model) return [];
  const live = ((data ?? []) as any[]).filter((f) => (f.status ?? "").toLowerCase() !== "cancelled");
  const lines: string[] = [];
  live.forEach((f, i) => {
    const cache = Array.isArray(f.tracking_cache) ? f.tracking_cache[0] : f.tracking_cache;
    const est = estimateDelivery(model, { trackingNumber: f.tracking_number, company: f.tracking_company, shippedAt: f.shipped_at ?? f.created_at, events: (cache?.events ?? []) as TrackingEventLike[] });
    if (est) lines.push(`- ${live.length > 1 ? `Paket ${i + 1}` : "Paketet"} (${f.tracking_number}): beräknas komma fram ${formatEstimate(est)}.`);
  });
  return lines.length ? ["BERÄKNAD LEVERANS ENLIGT SPÅRNINGEN (samma som kunden ser på spårningssidan; en uppskattning från tidigare paket, använd den när kunden undrar när paketet kommer):", ...lines] : [];
}
