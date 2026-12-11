import { supabaseService } from "@/lib/supabase/service-client";
import { buildEmailLineItems } from "@/lib/email/build-line-items";
import { buildTrackingLinkUrl } from "@/lib/tracking/token";
import { swedishTrackingText } from "@/lib/tracking/swedish-text";
import { siteUrl, type EmailItem, type AddressLike } from "./design";
import { firstNameOf, formatDate, formatSek } from "./format";
import type { TemplateVars } from "./variables";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/order-context.ts must never be imported into client code");
}

export type ShipmentInfo = {
  id: string;
  trackingNumber: string | null;
  carrier: string | null;
  status: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  notificationSentAt: string | null;
  itemIds: string[];
  itemQty: Record<string, number>;
  items: EmailItem[];
  carrierStatus: string | null;
  lastEventText: string | null;
  lastEventAt: string | null;
  trackingCheckedAt: string | null;
};

export type OrderContext = {
  id: string;
  orderNumber: string;
  email: string | null;
  phone: string | null;
  customerId: string | null;
  createdAt: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  isTest: boolean;
  total: number;
  subtotal: number;
  shipping: number;
  discounts: number;
  tax: number;
  currency: string;
  firstName: string | null;
  customerName: string | null;
  shippingAddress: AddressLike;
  items: EmailItem[];
  itemRows: Array<{ id: string; title: string; quantity: number; fulfilled: number; refunded: number; variantId: string | null; productId: string | null; sku: string | null }>;
  shipments: ShipmentInfo[];
  refunds: Array<{ id: string; amount: number; reason: string | null; createdAt: string; viaShopify: boolean }>;
  returns: Array<{ id: string; status: string; reason: string | null; resolution: string | null; createdAt: string }>;
  trackingPageUrl: string;
};

/** "#9010099" -- order numbers always shown with a leading #. */
export function displayOrderNumber(n: string | null | undefined): string {
  if (!n) return "";
  const s = String(n).trim();
  return s.startsWith("#") ? s : `#${s}`;
}

/**
 * Everything verified about one order, read fresh from the database. Used by automations (right
 * before sending) and by the AI fact-gathering. Never includes purchase prices, supplier data or
 * internal notes.
 */
export async function loadOrderContext(orderId: string): Promise<OrderContext | null> {
  const { data: o } = await supabaseService
    .from("orders")
    .select(
      "id, order_number, email, phone, customer_id, created_at, financial_status, fulfillment_status, cancelled_at, cancel_reason, is_test_order, total_price, subtotal_price, total_shipping, total_discounts, total_tax, currency_code, shipping_address_id, hidden_at"
    )
    .eq("id", orderId)
    .maybeSingle();
  if (!o) return null;

  const [{ data: address }, { data: items }, { data: fulfillments }, { data: refunds }, { data: returns }] = await Promise.all([
    o.shipping_address_id
      ? supabaseService.from("addresses").select("first_name, last_name, address1, address2, city, zip, country").eq("id", o.shipping_address_id).maybeSingle()
      : Promise.resolve({ data: null as any }),
    supabaseService
      .from("order_items")
      .select("id, title, sku, quantity, fulfilled_quantity, refunded_quantity, unit_price, discounted_unit_price, variant_id, product_id, image_url, variant_title_snapshot, product_variants(title)")
      .eq("order_id", orderId),
    supabaseService
      .from("fulfillments")
      .select("id, tracking_number, tracking_company, status, shipped_at, created_at, delivered_at, notification_sent_at, fulfillment_items(order_item_id, quantity), shipment_tracking_state(status, last_event_text, last_event_at, delivered_at, last_checked_at)")
      .eq("order_id", orderId)
      .order("created_at"),
    supabaseService.from("refunds").select("id, amount, reason, created_at, shopify_id").eq("order_id", orderId).order("created_at"),
    supabaseService.from("returns").select("id, status, reason, resolution, created_at").eq("order_id", orderId).order("created_at"),
  ]);

  const rows = (items ?? []) as any[];
  const emailItems = await buildEmailLineItems(
    rows.map((i) => ({
      id: i.id,
      title: i.title,
      quantity: i.quantity,
      unitPrice: Number(i.discounted_unit_price ?? i.unit_price),
      variantId: i.variant_id,
      productId: i.product_id,
      variantTitle: i.product_variants?.title ?? null,
      imageUrlSnapshot: i.image_url,
      variantTitleSnapshot: i.variant_title_snapshot,
    }))
  );
  const itemById = new Map(rows.map((r, idx) => [r.id, emailItems[idx]]));

  const shipments: ShipmentInfo[] = ((fulfillments ?? []) as any[])
    .filter((f) => (f.status ?? "").toLowerCase() !== "cancelled")
    .map((f) => {
      const st = Array.isArray(f.shipment_tracking_state) ? f.shipment_tracking_state[0] : f.shipment_tracking_state;
      const fi = (f.fulfillment_items ?? []) as any[];
      return {
        id: f.id,
        trackingNumber: f.tracking_number || null,
        carrier: f.tracking_company || null,
        status: f.status ?? null,
        shippedAt: f.shipped_at ?? f.created_at ?? null,
        deliveredAt: f.delivered_at ?? st?.delivered_at ?? null,
        notificationSentAt: f.notification_sent_at ?? null,
        itemIds: fi.map((x) => x.order_item_id),
        itemQty: Object.fromEntries(fi.map((x) => [x.order_item_id, Number(x.quantity) || 0])),
        items: fi
          .map((x) => {
            const base = itemById.get(x.order_item_id);
            return base ? { ...base, qty: Number(x.quantity) || base.qty } : null;
          })
          .filter(Boolean) as EmailItem[],
        carrierStatus: st?.status ?? null,
        lastEventText: swedishTrackingText(st?.last_event_text, st?.status),
        lastEventAt: st?.last_event_at ?? null,
        trackingCheckedAt: st?.last_checked_at ?? null,
      };
    });

  const name = address ? [address.first_name, address.last_name].filter(Boolean).join(" ").trim() || null : null;
  return {
    id: o.id,
    orderNumber: displayOrderNumber(o.order_number),
    email: o.email ?? null,
    phone: o.phone ?? null,
    customerId: o.customer_id ?? null,
    createdAt: o.created_at,
    financialStatus: o.financial_status ?? null,
    fulfillmentStatus: o.fulfillment_status ?? null,
    cancelledAt: o.cancelled_at ?? null,
    cancelReason: o.cancel_reason ?? null,
    isTest: !!o.is_test_order,
    total: Number(o.total_price ?? 0),
    subtotal: Number(o.subtotal_price ?? 0),
    shipping: Number(o.total_shipping ?? 0),
    discounts: Number(o.total_discounts ?? 0),
    tax: Number(o.total_tax ?? 0),
    currency: o.currency_code ?? "SEK",
    firstName: firstNameOf(address?.first_name ?? name),
    customerName: name,
    shippingAddress: address
      ? { name, address1: address.address1, address2: address.address2, zip: address.zip, city: address.city, country: address.country }
      : null,
    items: emailItems,
    itemRows: rows.map((r) => ({
      id: r.id,
      title: r.title,
      quantity: Number(r.quantity ?? 0),
      fulfilled: Number(r.fulfilled_quantity ?? 0),
      refunded: Number(r.refunded_quantity ?? 0),
      variantId: r.variant_id,
      productId: r.product_id,
      sku: r.sku ?? null,
    })),
    shipments,
    refunds: ((refunds ?? []) as any[]).map((r) => ({ id: r.id, amount: Number(r.amount ?? 0), reason: r.reason ?? null, createdAt: r.created_at, viaShopify: !!r.shopify_id })),
    returns: ((returns ?? []) as any[]).map((r) => ({ id: r.id, status: r.status, reason: r.reason ?? null, resolution: r.resolution ?? null, createdAt: r.created_at })),
    trackingPageUrl: buildTrackingLinkUrl(o.id, siteUrl()),
  };
}

export function isPaid(ctx: OrderContext): boolean {
  return ["paid", "partially_refunded", "partially_paid"].includes((ctx.financialStatus ?? "").toLowerCase());
}

export function isFullyRefunded(ctx: OrderContext): boolean {
  return (ctx.financialStatus ?? "").toLowerCase() === "refunded";
}

/** Items not yet in any shipment (minus refunded quantities). */
export function unshippedItems(ctx: OrderContext): EmailItem[] {
  const shipped = new Map<string, number>();
  for (const s of ctx.shipments) {
    for (const [id, qty] of Object.entries(s.itemQty)) shipped.set(id, (shipped.get(id) ?? 0) + qty);
  }
  const out: EmailItem[] = [];
  ctx.itemRows.forEach((r, idx) => {
    const left = r.quantity - r.refunded - (shipped.get(r.id) ?? 0);
    if (left > 0 && ctx.items[idx]) out.push({ ...ctx.items[idx], qty: left });
  });
  return out;
}

/** Common template variables for an order. */
export function orderVars(ctx: OrderContext, extra: TemplateVars = {}): TemplateVars {
  return {
    orderNumber: ctx.orderNumber,
    firstName: ctx.firstName,
    customerName: ctx.customerName,
    orderDate: formatDate(ctx.createdAt),
    orderTotal: formatSek(ctx.total),
    ...extra,
  };
}
