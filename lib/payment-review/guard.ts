import { supabaseService } from "@/lib/supabase/service-client";
import { activeStore } from "@/lib/shopify/stores";
import { getReviewSettings, type Review, type ReviewSettings } from "./store";

if (typeof window !== "undefined") {
  throw new Error("lib/payment-review/guard.ts must never be imported into client code");
}

export const BLOCKED_MESSAGE = "Betalningen granskas. Ordern får inte skickas förrän den är godkänd.";

type OrderRow = { id: string; source: string | null; shopify_store: string | null; created_at: string };

/**
 * May this order NOT be shipped (or counted as a sale) yet? Pure, unit-tested. In test mode nothing
 * is ever blocked. In live mode an order placed after the switch is blocked until it has been
 * approved -- also when it has no review yet, so an order can never slip out before its review.
 */
export function isBlocked(
  settings: Pick<ReviewSettings, "mode" | "live_started_at">,
  order: OrderRow,
  review: Pick<Review, "action_mode" | "decision" | "cancel_status"> | null,
  store: string
): boolean {
  // A cancellation that has started is finished even if the control is switched off meanwhile.
  if (review?.action_mode === "live" && review.cancel_status) return true;
  if (settings.mode !== "live" || !settings.live_started_at) return false;
  if (order.source !== "shopify" || order.shopify_store !== store) return false;
  if (new Date(order.created_at) < new Date(settings.live_started_at)) return false;
  return !review || !["approved", "not_applicable"].includes(review.decision);
}

/** Which of these orders are blocked. Throws if it cannot be read: never ship on a guess. */
export async function blockedOrderIds(orderIds: string[]): Promise<Set<string>> {
  if (!orderIds.length) return new Set();
  const [settings, orders, reviews] = await Promise.all([
    getReviewSettings(),
    supabaseService.from("orders").select("id, source, shopify_store, created_at").in("id", orderIds),
    supabaseService.from("payment_reviews").select("order_id, action_mode, decision, cancel_status").in("order_id", orderIds),
  ]);
  if (orders.error || reviews.error) throw new Error(`payment review check failed: ${(orders.error ?? reviews.error)!.message}`);
  const byOrder = new Map((reviews.data ?? []).map((r: any) => [r.order_id, r]));
  const store = activeStore();
  return new Set((orders.data ?? []).filter((o: any) => isBlocked(settings, o, byOrder.get(o.id) ?? null, store)).map((o: any) => o.id));
}

export async function isOrderBlocked(orderId: string): Promise<boolean> {
  return (await blockedOrderIds([orderId])).has(orderId);
}

/** Error text when a Shopify order must not be shipped now, otherwise null. */
export async function shipmentBlock(shopifyOrderId: string): Promise<string | null> {
  try {
    const { data, error } = await supabaseService.from("orders").select("id").eq("shopify_id", shopifyOrderId.split("/").pop()!).maybeSingle();
    if (error) throw new Error(error.message);
    return data && (await isOrderBlocked(data.id)) ? BLOCKED_MESSAGE : null;
  } catch (err) {
    console.error("shipmentBlock:", (err as Error).message);
    return "Kunde inte kontrollera om betalningen är godkänd. Försök igen.";
  }
}

/** The customer gets the Klarna e-mail for this cancellation, so not the general one as well. */
export async function hasOwnCancellationEmail(orderId: string): Promise<boolean> {
  const { data } = await supabaseService.from("payment_reviews").select("action_mode, decision, cancel_status").eq("order_id", orderId).maybeSingle();
  return !!data && data.action_mode === "live" && data.decision === "denied" && !!data.cancel_status;
}
