import { after } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { verifyTrackingToken } from "./token";
import { refreshTrackingCache } from "@/lib/tracking/seventeentrack";
import { estimateDelivery, getEstimateModel, type DeliveryEstimate } from "@/lib/tracking/delivery-estimate";

export type TrackingEvent = { timestamp: string; status: string; location?: string; description?: string };

export type ShipmentTracking = {
  fulfillmentId: string;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: string;
  events: TrackingEvent[];
  // True once this shipment has been registered with the 17TRACK API and is receiving real
  // status updates. False (not an error) whenever that integration isn't configured yet, or
  // hasn't registered this specific shipment -- the page shows "skickad" with no live events.
  registered: boolean;
  /** Expected delivery window (Stockholm dates, YYYY-MM-DD) from our delivered parcels; null when none. */
  estimate: DeliveryEstimate | null;
};

export type OrderTrackingResult =
  | { ok: false; reason: "not_found" | "rate_limited" | "invalid_token" }
  | { ok: true; orderNumber: string; notYetShipped: boolean; shipments: ShipmentTracking[] };

const RATE_LIMIT_WINDOW_MINUTES = 15;
const RATE_LIMIT_MAX_ATTEMPTS = 10;
// gettrackinfo re-reads are free (17TRACK already polls the carrier on its own schedule), so this
// just caps how often we hit their API, not a cost concern.
const CACHE_STALE_AFTER_MINUTES = 15;

async function loadShipments(
  orderId: string,
  // Tracking-number-only lookups show just the shipment(s) with that number.
  options: { onlyFulfillmentIds?: string[] } = {}
): Promise<ShipmentTracking[]> {
  let query = supabaseService
    .from("fulfillments")
    .select(
      "id, status, tracking_number, tracking_url, tracking_company, created_at, shipped_at, tracking_cache(events, tracking_api_registered_at, last_polled_at)"
    )
    .eq("order_id", orderId);
  if (options.onlyFulfillmentIds) query = query.in("id", options.onlyFulfillmentIds);
  const { data: fulfillments } = await query.order("created_at");

  const [carrierCodeByName, model] = await Promise.all([loadCarrierCodesByName(), getEstimateModel().catch(() => null)]);

  return (fulfillments ?? []).map((f: any) => {
    const cache = f.tracking_cache;
    const alreadyRegistered = Boolean(cache?.tracking_api_registered_at);

    if (f.tracking_number && isCacheStale(cache?.last_polled_at)) {
      const carrierCode = f.tracking_company ? carrierCodeByName.get(normalizeCarrierName(f.tracking_company)) ?? null : null;
      after(() => refreshTrackingCache(f.id, f.tracking_number, carrierCode, alreadyRegistered));
    }

    return {
      fulfillmentId: f.id,
      carrier: f.tracking_company ?? null,
      trackingNumber: f.tracking_number ?? null,
      trackingUrl: f.tracking_url ?? null,
      status: f.status,
      events: (cache?.events ?? []) as TrackingEvent[],
      registered: alreadyRegistered,
      estimate:
        model && f.tracking_number
          ? estimateDelivery(model, { trackingNumber: f.tracking_number, company: f.tracking_company, shippedAt: f.shipped_at ?? f.created_at, events: (cache?.events ?? []) as TrackingEvent[] })
          : null,
    };
  });
}

/** Caps lookups per IP (not per order number -- an attacker trying many order numbers against
 * one email, or many emails against one order number, is capped the same way either direction). */
async function checkRateLimit(ipAddress: string): Promise<boolean> {
  const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MINUTES * 60_000).toISOString();
  const { count } = await supabaseService
    .from("tracking_lookup_attempts")
    .select("id", { count: "exact", head: true })
    .eq("ip_address", ipAddress)
    .gte("attempted_at", since);
  return (count ?? 0) < RATE_LIMIT_MAX_ATTEMPTS;
}

/** Verifies order number + email match server-side before revealing anything. Never discloses
 * *why* a lookup failed (wrong email vs. no such order) -- both return the same generic result,
 * to prevent order-number enumeration. */
export async function lookupOrderTracking(orderNumber: string, email: string, ipAddress: string): Promise<OrderTrackingResult> {
  const allowed = await checkRateLimit(ipAddress);
  await supabaseService.from("tracking_lookup_attempts").insert({ ip_address: ipAddress, order_number: orderNumber.trim() });
  if (!allowed) return { ok: false, reason: "rate_limited" };

  const normalizedOrderNumber = orderNumber.trim();
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedOrderNumber || !normalizedEmail) return { ok: false, reason: "not_found" };

  const { data: order } = await supabaseService
    .from("orders")
    .select("id, order_number, email")
    .eq("order_number", normalizedOrderNumber)
    .maybeSingle();

  if (!order || !order.email || order.email.toLowerCase() !== normalizedEmail) {
    return { ok: false, reason: "not_found" };
  }

  const shipments = await loadShipments(order.id);
  return { ok: true, orderNumber: order.order_number, notYetShipped: shipments.length === 0, shipments };
}

/** Tracking numbers as carriers print them: letters and digits, sometimes with dashes or spaces. */
function normalizeTrackingNumber(input: string): string | null {
  const cleaned = input.replace(/[\s-]+/g, "").toUpperCase();
  return /^[A-Z0-9]{6,40}$/.test(cleaned) ? cleaned : null;
}

/**
 * Looks a parcel up by its tracking number alone. Whether the number belongs to Jawhara is decided
 * only from the shipments registered in Jawhara admin (the fulfillments table) -- an unknown number
 * is never sent to 17TRACK, so it costs no quota. A known number is then tracked through 17TRACK
 * exactly like the order-number + email lookup. Shows only that shipment's status (never the
 * customer's name, address or items) and shares the same per-IP rate limit.
 */
export async function lookupTrackingNumber(trackingNumber: string, ipAddress: string): Promise<OrderTrackingResult> {
  const allowed = await checkRateLimit(ipAddress);
  await supabaseService.from("tracking_lookup_attempts").insert({ ip_address: ipAddress, order_number: `sparning:${trackingNumber.trim().slice(0, 60)}` });
  if (!allowed) return { ok: false, reason: "rate_limited" };

  const normalized = normalizeTrackingNumber(trackingNumber);
  if (!normalized) return { ok: false, reason: "not_found" };

  // Letters and digits only (validated above), so ilike here is an exact, case-insensitive match.
  const { data: matches } = await supabaseService
    .from("fulfillments")
    .select("id, order_id, status, tracking_number, orders!inner(order_number, cancelled_at)")
    .ilike("tracking_number", normalized)
    .neq("status", "CANCELLED")
    .limit(5);
  const found = ((matches ?? []) as any[]).filter((f) => !f.orders?.cancelled_at);
  if (found.length === 0) return { ok: false, reason: "not_found" };

  const orderId = found[0].order_id as string;
  const shipments = await loadShipments(orderId, {
    onlyFulfillmentIds: found.filter((f) => f.order_id === orderId).map((f) => f.id as string),
  });
  return { ok: true, orderNumber: found[0].orders.order_number, notYetShipped: false, shipments };
}

/** Verifies the signed per-order token from a shipping-confirmation email's "Spåra mitt paket"
 * link -- no order number/email re-entry needed. The token only ever encodes an order id, so a
 * valid token already proves the holder received the original email; no further rate limiting
 * is needed (unlike the manual form, a token can't be brute-forced to enumerate orders). */
export async function lookupOrderTrackingByToken(token: string): Promise<OrderTrackingResult> {
  const verified = verifyTrackingToken(token);
  if (!verified) return { ok: false, reason: "invalid_token" };

  const { data: order } = await supabaseService.from("orders").select("id, order_number").eq("id", verified.orderId).maybeSingle();
  if (!order) return { ok: false, reason: "invalid_token" };

  const shipments = await loadShipments(order.id);
  return { ok: true, orderNumber: order.order_number, notYetShipped: shipments.length === 0, shipments };
}

function isCacheStale(lastPolledAt: string | null | undefined): boolean {
  if (!lastPolledAt) return true;
  return Date.now() - new Date(lastPolledAt).getTime() > CACHE_STALE_AFTER_MINUTES * 60_000;
}

export function normalizeCarrierName(name: string): string {
  return name.trim().toLowerCase();
}

/** Registers tracking numbers with 17TRACK as soon as a fulfillment gets one -- at fulfillment
 * creation or Shopify sync, not at a customer's first lookup. Without this, the customer who
 * happens to be the first to check an order's tracking is also the one who hits 17TRACK's first-
 * sync lag (it needs a few minutes after registration to backfill carrier history). Call this
 * right after the fulfillment rows are written so that gap is already closed by the time anyone
 * actually looks. Safe to call for fulfillments that are already registered -- 17TRACK's own
 * register endpoint treats that as a no-op, and refreshTrackingCache never throws. */
export async function registerFulfillmentsForTracking(
  fulfillments: Array<{ id: string; trackingNumber: string | null; trackingCompany: string | null }>
): Promise<void> {
  const withTracking = fulfillments.filter((f) => f.trackingNumber);
  if (withTracking.length === 0) return;

  const [carrierCodeByName, model] = await Promise.all([loadCarrierCodesByName(), getEstimateModel().catch(() => null)]);
  for (const f of withTracking) {
    const carrierCode = f.trackingCompany ? carrierCodeByName.get(normalizeCarrierName(f.trackingCompany)) ?? null : null;
    after(() => refreshTrackingCache(f.id, f.trackingNumber!, carrierCode, false));
  }
}

/** shipping_carriers.tracking_api_carrier_code is set per-carrier in the admin (once the real
 * 17TRACK code is looked up) -- fulfillments.tracking_company is free text copied at fulfillment
 * creation (see components/admin/fulfillment-form.tsx), not a foreign key, so carriers are
 * matched by name. Unmatched or uncoded carriers fall back to 17TRACK's own auto-detection. */
export async function loadCarrierCodesByName(): Promise<Map<string, number>> {
  const { data } = await supabaseService.from("shipping_carriers").select("name, tracking_api_carrier_code");
  const map = new Map<string, number>();
  for (const c of data ?? []) {
    if (c.tracking_api_carrier_code != null) map.set(normalizeCarrierName(c.name), c.tracking_api_carrier_code);
  }
  return map;
}
