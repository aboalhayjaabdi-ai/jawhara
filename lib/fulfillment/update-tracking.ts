import { supabaseService } from "@/lib/supabase/service-client";
import { updateShopifyFulfillmentTracking } from "@/lib/shopify/fulfillment-sync";
import { registerFulfillmentsForTracking } from "@/lib/tracking/lookup";
import { detectCarrierFromTrackingNumber } from "@/lib/tracking/detect-carrier";
import { sendShippingEmailForFulfillment } from "@/lib/email/fulfillment-shipping-email";

if (typeof window !== "undefined") {
  throw new Error("lib/fulfillment/update-tracking.ts must never be imported into client code");
}

export type UpdateTrackingResult = { ok: true; notified: boolean } | { ok: false; error: string };

/**
 * Sets an existing shipment's tracking number/URL -- pushes the change to Shopify FIRST (when the
 * shipment has a Shopify fulfillment) and only updates Supabase once Shopify confirms it. Shopify's
 * own notification stays off. Adding the FIRST tracking number to a shipment sends Jawhara's
 * shipping email with it; correcting a number the customer already got does not send a second one.
 * With `quietForTestOrders` (the tracking page and Claude, like the ERP API), a test order gets no
 * email and no 17TRACK registration; the order page keeps sending them, as it always has.
 *
 * Shared by the order page's "Redigera spårning" (orders/[id]/actions/fulfillment-edit.ts), the
 * tracking page (orders/sparning) and the owner's Claude connector (lib/fulfillment/item-tracking.ts).
 */
export async function updateFulfillmentTracking(fulfillmentId: string, orderId: string, input: { trackingNumber: string; trackingUrl?: string | null; quietForTestOrders?: boolean }): Promise<UpdateTrackingResult> {
  const { data: fulfillment } = await supabaseService
    .from("fulfillments")
    .select("id, order_id, shopify_fulfillment_id, status, tracking_number, orders(is_test_order)")
    .eq("id", fulfillmentId)
    .maybeSingle();
  if (!fulfillment || fulfillment.order_id !== orderId) return { ok: false, error: "Leveransen hittades inte." };
  if (fulfillment.status === "CANCELLED") return { ok: false, error: "En avbruten leverans kan inte redigeras." };
  const testOrder = !!(fulfillment.orders as any)?.is_test_order;
  const addingFirstTracking = !fulfillment.tracking_number && !!input.trackingNumber.trim();

  const trackingCompany = detectCarrierFromTrackingNumber(input.trackingNumber);

  if (fulfillment.shopify_fulfillment_id) {
    const result = await updateShopifyFulfillmentTracking({
      shopifyFulfillmentId: fulfillment.shopify_fulfillment_id,
      trackingNumber: input.trackingNumber,
      trackingCompany,
      trackingUrl: input.trackingUrl || null,
    });
    if (!result.ok) return { ok: false, error: `Shopify nekade ändringen: ${result.error}` };
  }

  const { error } = await supabaseService
    .from("fulfillments")
    .update({ tracking_number: input.trackingNumber, tracking_company: trackingCompany, tracking_url: input.trackingUrl || null })
    .eq("id", fulfillmentId);
  if (error) return { ok: false, error: "Kunde inte spara spårningsnumret." };
  if (testOrder && input.quietForTestOrders) return { ok: true, notified: false };
  await registerFulfillmentsForTracking([{ id: fulfillmentId, trackingNumber: input.trackingNumber, trackingCompany }]);
  const notified = addingFirstTracking ? await sendShippingEmailForFulfillment(fulfillmentId) : false;
  return { ok: true, notified };
}
