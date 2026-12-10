import { supabaseService } from "@/lib/supabase/service-client";
import { sendShippingConfirmationEmail } from "./shipping-confirmation";
import { buildEmailLineItems } from "./build-line-items";
import { scheduleReviewRequest } from "@/lib/reviews/schedule";

if (typeof window !== "undefined") {
  throw new Error("lib/email/fulfillment-shipping-email.ts must never be imported into client code");
}

/**
 * Sends the shipping confirmation for one fulfillment, built entirely from what is stored for it
 * (its items, the order's address and email, its tracking number), and stamps
 * fulfillments.notification_sent_at once Resend has accepted it. The one place every admin path
 * sends this email from -- creating a shipment (single or bulk) and adding tracking to a shipment
 * that had none -- so there is no per-path option to skip it and no role that sends it differently.
 *
 * Never throws: a failed send is logged by sendEmail (integration_errors) and the shipment itself
 * stands. Returns whether the email went out.
 */
export async function sendShippingEmailForFulfillment(
  fulfillmentId: string,
  // Testing only (app/api/email-health): sends this real shipment's email to `testRecipient` with a
  // [TEST] subject instead of to the customer, and does not stamp notification_sent_at.
  options: { testRecipient?: string } = {}
): Promise<boolean> {
  try {
    const { data: f } = await supabaseService
      .from("fulfillments")
      .select(
        "id, tracking_number, tracking_company, orders!inner(id, order_number, email, shipping_address_id), fulfillment_items(quantity, order_items(id, title, unit_price, discounted_unit_price, variant_id, product_id, image_url, variant_title_snapshot, product_variants(title)))"
      )
      .eq("id", fulfillmentId)
      .maybeSingle();
    const order = (f as any)?.orders;
    if (!f || !order?.email) return false;

    const { data: address } = order.shipping_address_id
      ? await supabaseService
          .from("addresses")
          .select("first_name, last_name, address1, address2, city, zip, country")
          .eq("id", order.shipping_address_id)
          .maybeSingle()
      : { data: null };

    const lineItems = await buildEmailLineItems(
      ((f as any).fulfillment_items ?? [])
        .filter((fi: any) => fi.order_items)
        .map((fi: any) => {
          const item = fi.order_items;
          return {
            id: item.id,
            title: item.title,
            quantity: fi.quantity,
            unitPrice: Number(item.discounted_unit_price ?? item.unit_price),
            variantId: item.variant_id,
            productId: item.product_id,
            variantTitle: item.product_variants?.title ?? null,
            imageUrlSnapshot: item.image_url,
            variantTitleSnapshot: item.variant_title_snapshot,
          };
        })
    );

    // Partial shipment: whatever of the order is neither in a shipment yet nor refunded/cancelled
    // is listed as "skickas separat", so the e-mail never implies everything has shipped.
    const remainingItems = await unshippedItems(order.id);

    const sent = await sendShippingConfirmationEmail({
      to: options.testRecipient ?? order.email,
      subjectPrefix: options.testRecipient ? "[TEST] " : undefined,
      orderId: order.id,
      orderNumber: order.order_number,
      items: lineItems,
      shippingAddress: address
        ? {
            name: [address.first_name, address.last_name].filter(Boolean).join(" "),
            address1: address.address1,
            address2: address.address2,
            city: address.city,
            zip: address.zip,
            country: address.country,
          }
        : null,
      remainingItems,
      firstName: address?.first_name ?? null,
      trackingNumber: f.tracking_number || null,
      carrier: f.tracking_company || null,
      // One shipping email per shipment, even if this is retried (lib/fulfillment/shipment-intents.ts
      // finishes interrupted shipments): Resend never sends a second email with the same key.
      idempotencyKey: options.testRecipient ? undefined : `shipping-confirmation/${fulfillmentId}`,
    });
    // "invalid_idempotent_request": this shipment's email already went out earlier with different
    // content (e.g. a template edit since) -- it was sent, so it is recorded as sent, never resent.
    const alreadySent = !sent.ok && !options.testRecipient && /^invalid_idempotent_request/.test(sent.error);
    if (!sent.ok && !alreadySent) return false;
    if (options.testRecipient) return true;
    await supabaseService.from("fulfillments").update({ notification_sent_at: new Date().toISOString() }).eq("id", fulfillmentId);
    // The review-request email goes out 14 days after this (once per order: the first shipment's
    // email starts the countdown, later ones never restart it).
    await scheduleReviewRequest(order.id);
    return true;
  } catch (err) {
    console.error(`Shipping email for fulfillment ${fulfillmentId} failed:`, err);
    return false;
  }
}

/** Items of the order not covered by any shipment (minus refunded quantities). */
async function unshippedItems(orderId: string) {
  const [{ data: items }, { data: shipped }] = await Promise.all([
    supabaseService
      .from("order_items")
      .select("id, title, quantity, refunded_quantity, unit_price, discounted_unit_price, variant_id, product_id, image_url, variant_title_snapshot, product_variants(title)")
      .eq("order_id", orderId),
    supabaseService.from("fulfillment_items").select("order_item_id, quantity, fulfillments!inner(order_id, status)").eq("fulfillments.order_id", orderId).neq("fulfillments.status", "cancelled"),
  ]);
  const shippedQty = new Map<string, number>();
  for (const row of (shipped ?? []) as any[]) shippedQty.set(row.order_item_id, (shippedQty.get(row.order_item_id) ?? 0) + Number(row.quantity ?? 0));
  const rows = ((items ?? []) as any[])
    .map((i) => ({ i, left: Number(i.quantity ?? 0) - Number(i.refunded_quantity ?? 0) - (shippedQty.get(i.id) ?? 0) }))
    .filter((x) => x.left > 0);
  if (!rows.length) return [];
  return buildEmailLineItems(
    rows.map(({ i, left }) => ({
      id: i.id,
      title: i.title,
      quantity: left,
      unitPrice: Number(i.discounted_unit_price ?? i.unit_price),
      variantId: i.variant_id,
      productId: i.product_id,
      variantTitle: i.product_variants?.title ?? null,
      imageUrlSnapshot: i.image_url,
      variantTitleSnapshot: i.variant_title_snapshot,
    }))
  );
}
