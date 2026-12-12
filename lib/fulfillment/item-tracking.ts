import { supabaseService } from "@/lib/supabase/service-client";
import { getOrderItemImages } from "@/lib/order-images";
import { normalizeVariantTitle } from "@/lib/variant-title";
import { stockholmDayStart, addDays } from "@/lib/stockholm-time";
import { createShipment, type ShipmentOrigin } from "@/lib/erp/shipments";
import { ErpError } from "@/lib/erp/http";
import { updateFulfillmentTracking } from "@/lib/fulfillment/update-tracking";
import {
  PAYABLE_STATUSES,
  PLAN_ERROR_TEXT,
  planItemTracking,
  type PlanEntry,
  type PlanFulfillment,
  type PlanItem,
  type PlanOrder,
  type PlanStep,
} from "@/lib/fulfillment/item-tracking-plan";

if (typeof window !== "undefined") {
  throw new Error("lib/fulfillment/item-tracking.ts must never be imported into client code");
}

/**
 * Tracking numbers per product: what admin → Ordrar → Spårningsnummer and the owner's Claude
 * connector (/api/mcp/frakt) show and save. Saving goes through the exact same building blocks as
 * the order page and the ERP API -- Shopify first, then Supabase, 17TRACK and Jawhara's shipping
 * email (lib/erp/shipments.ts createShipment, lib/fulfillment/update-tracking.ts) -- so a number
 * entered here behaves exactly like one entered on the order page.
 */

export type ItemTracking = { fulfillmentId: string; trackingNumber: string | null; carrier: string | null; url: string | null };

export type TrackingItemView = {
  id: string;
  title: string;
  variant: string | null;
  sku: string | null;
  quantity: number;
  shipped: number;
  refunded: number;
  imageUrl: string | null;
  tracking: ItemTracking[];
  /** Still needs a number: something left to ship, or shipped without a number. */
  needsTracking: boolean;
};

export type TrackingOrderView = {
  id: string;
  orderNumber: string;
  createdAt: string;
  recipient: string | null;
  country: string | null;
  testOrder: boolean;
  blocked: "cancelled" | "hidden" | "unpaid" | null;
  items: TrackingItemView[];
  missing: number;
};

const MAX_ORDERS = 400;
const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

export function normalizeOrderNumber(raw: string): string | null {
  const s = String(raw ?? "").trim().replace(/^#/, "").toUpperCase();
  return /^[A-Z0-9-]{3,20}$/.test(s) ? `#${s}` : null;
}

/**
 * Orders placed between two Stockholm dates (inclusive), or the given order numbers, with every
 * product and the tracking number(s) it was shipped with. `show: "missing"` keeps only orders where
 * some product still has no number. Period lists skip cancelled, hidden and unpaid orders; a lookup
 * by order number includes them, marked `blocked`.
 */
export async function listOrdersForTracking(input: { from?: string; to?: string; orderNumbers?: string[]; show?: "missing" | "all" }): Promise<{ orders: TrackingOrderView[]; truncated: boolean; notFound: string[] }> {
  const byNumber = (input.orderNumbers ?? []).map(normalizeOrderNumber).filter((n): n is string => !!n);
  let q = supabaseService
    .from("orders")
    .select("id, order_number, created_at, financial_status, cancelled_at, hidden_at, is_test_order, shipping_address_id")
    .order("created_at", { ascending: true })
    .limit(MAX_ORDERS + 1);
  if (byNumber.length) {
    q = q.in("order_number", byNumber.slice(0, 200));
  } else {
    const isDate = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
    if (!isDate(input.from) || !isDate(input.to)) throw new Error("from/to must be YYYY-MM-DD");
    q = q
      .gte("created_at", stockholmDayStart(input.from!).toISOString())
      .lt("created_at", stockholmDayStart(addDays(input.to!, 1)).toISOString())
      .is("cancelled_at", null)
      .is("hidden_at", null)
      .in("financial_status", PAYABLE_STATUSES);
  }
  const { data: rawOrders, error } = await q;
  if (error) throw new Error(`could not list orders: ${error.message}`);
  const truncated = (rawOrders ?? []).length > MAX_ORDERS;
  const orders = (rawOrders ?? []).slice(0, MAX_ORDERS);
  const ids = orders.map((o) => o.id);
  const notFound = byNumber.filter((n) => !orders.some((o) => o.order_number.toUpperCase() === n));
  if (!ids.length) return { orders: [], truncated, notFound };

  const addressIds = orders.map((o) => o.shipping_address_id).filter((a): a is string => !!a);
  const [items, shipments, addresses] = await Promise.all([
    Promise.all(
      chunk(ids, 150).map((part) =>
        supabaseService
          .from("order_items")
          .select("id, order_id, title, sku, quantity, fulfilled_quantity, refunded_quantity, image_url, variant_id, product_id, variant_title_snapshot, product_variants(title)")
          .in("order_id", part)
          .order("id")
      )
    ).then((rs) => rs.flatMap((r) => r.data ?? [])),
    Promise.all(
      chunk(ids, 150).map((part) =>
        supabaseService
          .from("fulfillments")
          .select("id, order_id, status, tracking_number, tracking_company, tracking_url, created_at, fulfillment_items(order_item_id)")
          .in("order_id", part)
          .neq("status", "CANCELLED")
          .order("created_at")
      )
    ).then((rs) => rs.flatMap((r) => r.data ?? [])),
    addressIds.length
      ? Promise.all(chunk(addressIds, 150).map((part) => supabaseService.from("addresses").select("id, first_name, last_name, country").in("id", part))).then((rs) => rs.flatMap((r) => r.data ?? []))
      : Promise.resolve([] as any[]),
  ]);

  const needImages = items.filter((i: any) => i.image_url == null);
  const liveImages = needImages.length ? await getOrderItemImages(needImages.map((i: any) => ({ id: i.id, variantId: i.variant_id, productId: i.product_id }))) : {};
  const addressById = new Map(addresses.map((a: any) => [a.id, a]));

  const result: TrackingOrderView[] = orders.map((o) => {
    const orderShipments = shipments.filter((f: any) => f.order_id === o.id);
    const orderItems: TrackingItemView[] = items
      .filter((i: any) => i.order_id === o.id)
      .map((i: any) => {
        const tracking = orderShipments
          .filter((f: any) => (f.fulfillment_items ?? []).some((fi: any) => fi.order_item_id === i.id))
          .map((f: any) => ({ fulfillmentId: f.id, trackingNumber: f.tracking_number ?? null, carrier: f.tracking_company ?? null, url: f.tracking_url ?? null }));
        const leftToShip = Math.max(0, i.quantity - (i.fulfilled_quantity ?? 0) - (i.refunded_quantity ?? 0));
        const fullyRefunded = (i.refunded_quantity ?? 0) >= i.quantity;
        return {
          id: i.id,
          title: i.title,
          variant: normalizeVariantTitle(i.variant_title_snapshot ?? i.product_variants?.title),
          sku: i.sku ?? null,
          quantity: i.quantity,
          shipped: i.fulfilled_quantity ?? 0,
          refunded: i.refunded_quantity ?? 0,
          imageUrl: i.image_url ?? (liveImages as any)[i.id]?.imageUrl ?? null,
          tracking,
          needsTracking: !fullyRefunded && (leftToShip > 0 || tracking.some((t) => !t.trackingNumber)),
        };
      });
    const address = o.shipping_address_id ? addressById.get(o.shipping_address_id) : null;
    return {
      id: o.id,
      orderNumber: o.order_number,
      createdAt: o.created_at,
      recipient: address ? [address.first_name, address.last_name].filter(Boolean).join(" ") || null : null,
      country: address?.country ?? null,
      testOrder: !!o.is_test_order,
      blocked: o.cancelled_at ? "cancelled" : o.hidden_at ? "hidden" : !PAYABLE_STATUSES.includes(o.financial_status ?? "") ? "unpaid" : null,
      items: orderItems,
      missing: orderItems.filter((i) => i.needsTracking).length,
    };
  });

  const shown = input.show === "missing" && !byNumber.length ? result.filter((o) => o.missing > 0) : result;
  return { orders: shown, truncated, notFound };
}

/** What saving these entries would do, without writing anything. */
export async function previewItemTracking(entries: PlanEntry[]): Promise<PlanStep[]> {
  const clean = (Array.isArray(entries) ? entries : [])
    .filter((e) => e && typeof e.orderItemId === "string" && /^[0-9a-f-]{36}$/i.test(e.orderItemId))
    .slice(0, 500)
    .map((e) => ({ orderItemId: e.orderItemId, trackingNumber: String(e.trackingNumber ?? "").slice(0, 80) }));
  if (!clean.length) return [];

  const itemIds = [...new Set(clean.map((e) => e.orderItemId))];
  const rawItems = (
    await Promise.all(
      chunk(itemIds, 150).map((part) =>
        supabaseService.from("order_items").select("id, order_id, title, quantity, fulfilled_quantity, refunded_quantity, variant_title_snapshot, product_variants(title)").in("id", part)
      )
    )
  ).flatMap((r) => r.data ?? []);
  const orderIds = [...new Set(rawItems.map((i: any) => i.order_id as string))];
  const [rawOrders, siblingItems, rawShipments] = orderIds.length
    ? await Promise.all([
        Promise.all(chunk(orderIds, 150).map((part) => supabaseService.from("orders").select("id, order_number, financial_status, cancelled_at, hidden_at, is_test_order").in("id", part))).then((rs) =>
          rs.flatMap((r) => r.data ?? [])
        ),
        // Every line of these orders, so a shared package can name the other products in it.
        Promise.all(
          chunk(orderIds, 150).map((part) =>
            supabaseService.from("order_items").select("id, order_id, title, quantity, fulfilled_quantity, refunded_quantity, variant_title_snapshot, product_variants(title)").in("order_id", part)
          )
        ).then((rs) => rs.flatMap((r) => r.data ?? [])),
        Promise.all(
          chunk(orderIds, 150).map((part) => supabaseService.from("fulfillments").select("id, order_id, tracking_number, status, fulfillment_items(order_item_id)").in("order_id", part).neq("status", "CANCELLED"))
        ).then((rs) => rs.flatMap((r) => r.data ?? [])),
      ])
    : [[], [], []];

  const items: PlanItem[] = siblingItems.map((i: any) => ({
    id: i.id,
    orderId: i.order_id,
    title: i.title,
    variant: normalizeVariantTitle(i.variant_title_snapshot ?? i.product_variants?.title),
    quantity: i.quantity,
    fulfilledQuantity: i.fulfilled_quantity ?? 0,
    refundedQuantity: i.refunded_quantity ?? 0,
  }));
  const orders: PlanOrder[] = rawOrders.map((o: any) => ({
    id: o.id,
    orderNumber: o.order_number,
    financialStatus: o.financial_status,
    cancelled: !!o.cancelled_at,
    hidden: !!o.hidden_at,
    testOrder: !!o.is_test_order,
  }));
  const fulfillments: PlanFulfillment[] = rawShipments.map((f: any) => ({
    id: f.id,
    orderId: f.order_id,
    trackingNumber: f.tracking_number ?? null,
    itemIds: (f.fulfillment_items ?? []).map((fi: any) => fi.order_item_id),
  }));
  return planItemTracking({ entries: clean, items, orders, fulfillments });
}

export type SavedStep = PlanStep & { outcome: "saved" | "pending" | "unchanged" | "failed"; customerNotified?: boolean; detail?: string };

const ERP_ERROR_SV: Record<string, string> = {
  order_cancelled: PLAN_ERROR_TEXT.order_cancelled,
  order_hidden: PLAN_ERROR_TEXT.order_hidden,
  order_unpaid: PLAN_ERROR_TEXT.order_unpaid,
  nothing_to_fulfill: "Inget kvar att skicka i ordern.",
  quantity_exceeds_remaining: "Fler än det som är kvar att skicka.",
  shipment_in_progress: "Leveransen med detta nummer registreras redan. Vänta en minut och försök igen.",
  line_not_in_shopify: "Produkten saknar Shopify-koppling.",
  shopify_rejected: "Shopify nekade leveransen.",
};

/**
 * Saves the entries: plans them again from the current data (never from what a browser or Claude
 * sends back as a plan), then carries out each step. A step that fails does not stop the others.
 */
export async function saveItemTracking(entries: PlanEntry[], origin: ShipmentOrigin): Promise<SavedStep[]> {
  const steps = await previewItemTracking(entries);
  const out: SavedStep[] = [];
  for (const step of steps) {
    if (step.kind === "error") {
      out.push({ ...step, outcome: "failed" });
      continue;
    }
    if (step.kind === "unchanged") {
      out.push({ ...step, outcome: "unchanged" });
      continue;
    }
    if (step.kind === "new_shipment") {
      try {
        const res = await createShipment(
          { orderNumber: step.orderNumber, trackingNumber: step.trackingNumber, items: step.items.map((i) => ({ lineId: i.orderItemId, quantity: i.quantity })) },
          origin
        );
        const body = res.body as any;
        if (body?.result === "already_registered") out.push({ ...step, outcome: "unchanged" });
        else if (res.status === 202) out.push({ ...step, outcome: "pending", detail: "Registrerad i Shopify; resten slutförs automatiskt inom några minuter." });
        else out.push({ ...step, outcome: "saved", customerNotified: !!body?.shipment?.customerNotified });
      } catch (err) {
        const detail = err instanceof ErpError ? `${ERP_ERROR_SV[err.code] ?? PLAN_ERROR_TEXT.save_failed} ${err.code === "shopify_rejected" ? err.message : ""}`.trim() : PLAN_ERROR_TEXT.save_failed;
        if (!(err instanceof ErpError)) console.error("saveItemTracking: createShipment failed", err);
        out.push({ ...step, outcome: "failed", detail });
      }
      continue;
    }
    // add_tracking / change_tracking on an existing shipment
    const res = await updateFulfillmentTracking(step.fulfillmentId, step.orderId, { trackingNumber: step.trackingNumber, quietForTestOrders: true });
    if (!res.ok) {
      out.push({ ...step, outcome: "failed", detail: res.error });
      continue;
    }
    await supabaseService.from("audit_log").insert({
      actor_id: origin.actorId,
      action: origin.auditAction.replace(/create_fulfillment$/, "edit_fulfillment_tracking"),
      entity_type: "order",
      entity_id: step.orderId,
      detail: { fulfillmentId: step.fulfillmentId, trackingNumber: step.trackingNumber, previous: step.previous, notified: res.notified },
    });
    out.push({ ...step, outcome: "saved", customerNotified: res.notified });
  }
  return out;
}
