/**
 * Pure planning for "tracking number per product" (admin → Ordrar → Spårningsnummer and the
 * owner's Claude connector). Given what the person entered (one tracking number per order line)
 * and the order's current shipments, decides what will happen to each line -- without writing
 * anything. lib/fulfillment/item-tracking.ts loads the data and carries the plan out.
 *
 * The rules, in short:
 * - Lines of one order that get the same number travel in one package: one new shipment holds
 *   every line that still has something left to ship.
 * - A line that was already marked as shipped without a number (e.g. "Markera som fulfilled" in
 *   the order list) gets the number on that existing shipment. Same for a correction.
 * - A shipment is one package with one number: its number is only set or changed when every line
 *   in it gets the same number. Otherwise the line is reported, never guessed.
 *
 * No database or server imports: unit tested in tests/fulfillment/item-tracking-plan.test.ts.
 */

export const PAYABLE_STATUSES = ["PAID", "PARTIALLY_REFUNDED", "paid", "partially_refunded"];

/** Spaces and dashes removed, upper case; null when it cannot be a tracking number. */
export function normalizeTrackingNumber(raw: string): string | null {
  const s = (raw ?? "").replace(/[\s-]+/g, "").toUpperCase();
  return /^[A-Z0-9]{6,40}$/.test(s) ? s : null;
}

export type PlanEntry = { orderItemId: string; trackingNumber: string };

export type PlanItem = {
  id: string;
  orderId: string;
  title: string;
  variant: string | null;
  quantity: number;
  fulfilledQuantity: number;
  refundedQuantity: number;
};

export type PlanOrder = {
  id: string;
  orderNumber: string;
  financialStatus: string | null;
  cancelled: boolean;
  hidden: boolean;
  testOrder: boolean;
};

export type PlanFulfillment = {
  id: string;
  orderId: string;
  trackingNumber: string | null;
  /** order_item ids in this shipment */
  itemIds: string[];
};

export type StepItem = { orderItemId: string; title: string; variant: string | null; quantity: number };

export type PlanErrorCode =
  | "item_not_found"
  | "invalid_tracking"
  | "order_cancelled"
  | "order_hidden"
  | "order_unpaid"
  | "nothing_left"
  | "multiple_shipments"
  | "shared_package"
  | "number_on_other_shipment"
  | "save_failed";

export type PlanStep =
  | { kind: "new_shipment"; orderId: string; orderNumber: string; trackingNumber: string; items: StepItem[]; testOrder: boolean }
  | {
      kind: "add_tracking" | "change_tracking";
      orderId: string;
      orderNumber: string;
      fulfillmentId: string;
      trackingNumber: string;
      previous: string | null;
      items: StepItem[];
      testOrder: boolean;
    }
  | { kind: "unchanged"; orderId: string; orderNumber: string; trackingNumber: string; items: StepItem[] }
  | { kind: "error"; code: PlanErrorCode; orderId: string | null; orderNumber: string | null; trackingNumber: string; items: StepItem[]; message: string };

const left = (i: PlanItem) => Math.max(0, i.quantity - i.fulfilledQuantity - i.refundedQuantity);
const same = (a: string | null, b: string) => !!a && a.toUpperCase() === b.toUpperCase();
const stepItem = (i: PlanItem, quantity = i.quantity): StepItem => ({ orderItemId: i.id, title: i.title, variant: i.variant, quantity });
const label = (i: PlanItem) => [i.title, i.variant].filter(Boolean).join(" – ");

export const PLAN_ERROR_TEXT: Record<PlanErrorCode, string> = {
  item_not_found: "Produkten hittades inte.",
  invalid_tracking: "Ogiltigt spårningsnummer (6–40 bokstäver och siffror).",
  order_cancelled: "Ordern är avbruten – skicka den inte.",
  order_hidden: "Ordern är borttagen från listan.",
  order_unpaid: "Ordern är inte betald.",
  nothing_left: "Inget kvar att skicka för produkten (återbetald).",
  multiple_shipments: "Produkten ligger i flera leveranser – ändra spårningen på ordersidan.",
  shared_package: "Produkten skickades i samma paket som andra produkter i ordern. Ange samma nummer för dem också, eller ändra på ordersidan.",
  number_on_other_shipment: "Numret finns redan på en annan leverans i ordern. Lägg till produkten via ordersidan.",
  save_failed: "Kunde inte spara.",
};

export function planItemTracking(input: { entries: PlanEntry[]; items: PlanItem[]; orders: PlanOrder[]; fulfillments: PlanFulfillment[] }): PlanStep[] {
  const itemById = new Map(input.items.map((i) => [i.id, i]));
  const orderById = new Map(input.orders.map((o) => [o.id, o]));
  const steps: PlanStep[] = [];
  const error = (code: PlanErrorCode, order: PlanOrder | null, trackingNumber: string, items: StepItem[], extra?: string) =>
    steps.push({ kind: "error", code, orderId: order?.id ?? null, orderNumber: order?.orderNumber ?? null, trackingNumber, items, message: extra ? `${PLAN_ERROR_TEXT[code]} ${extra}` : PLAN_ERROR_TEXT[code] });

  // One number per line: the last one given wins (a line can only be in one package).
  const byItem = new Map<string, string>();
  for (const e of input.entries) {
    if (!e || typeof e.orderItemId !== "string") continue;
    byItem.set(e.orderItemId, String(e.trackingNumber ?? ""));
  }

  // Group lines by order + number, in the order they were given.
  const groups = new Map<string, { order: PlanOrder; trackingNumber: string; items: PlanItem[] }>();
  for (const [itemId, raw] of byItem) {
    const item = itemById.get(itemId);
    const order = item ? orderById.get(item.orderId) ?? null : null;
    if (!item || !order) {
      error("item_not_found", null, raw, [{ orderItemId: itemId, title: "?", variant: null, quantity: 0 }]);
      continue;
    }
    const trackingNumber = normalizeTrackingNumber(raw);
    if (!trackingNumber) {
      error("invalid_tracking", order, raw, [stepItem(item)]);
      continue;
    }
    const key = `${order.id}|${trackingNumber}`;
    const g = groups.get(key) ?? { order, trackingNumber, items: [] };
    g.items.push(item);
    groups.set(key, g);
  }

  for (const { order, trackingNumber, items } of groups.values()) {
    const blocked: PlanErrorCode | null = order.cancelled ? "order_cancelled" : order.hidden ? "order_hidden" : !PAYABLE_STATUSES.includes(order.financialStatus ?? "") ? "order_unpaid" : null;
    if (blocked) {
      error(blocked, order, trackingNumber, items.map((i) => stepItem(i)));
      continue;
    }

    const orderShipments = input.fulfillments.filter((f) => f.orderId === order.id);
    const groupIds = new Set(items.map((i) => i.id));
    const newLines: StepItem[] = [];
    const unchanged: StepItem[] = [];
    const onShipment = new Map<string, PlanItem[]>();

    for (const item of items) {
      const shipments = orderShipments.filter((f) => f.itemIds.includes(item.id));
      if (shipments.some((f) => same(f.trackingNumber, trackingNumber))) {
        unchanged.push(stepItem(item));
      } else if (left(item) > 0) {
        newLines.push(stepItem(item, left(item)));
      } else if (shipments.length === 0) {
        error("nothing_left", order, trackingNumber, [stepItem(item)]);
      } else {
        const untracked = shipments.filter((f) => !f.trackingNumber);
        const target = untracked.length === 1 ? untracked[0] : untracked.length === 0 && shipments.length === 1 ? shipments[0] : null;
        if (!target) error("multiple_shipments", order, trackingNumber, [stepItem(item)]);
        else onShipment.set(target.id, [...(onShipment.get(target.id) ?? []), item]);
      }
    }

    if (unchanged.length) steps.push({ kind: "unchanged", orderId: order.id, orderNumber: order.orderNumber, trackingNumber, items: unchanged });

    if (newLines.length) {
      // The number is already on another package of this order: a second shipment with the same
      // number is not allowed (the ERP path would treat it as already registered).
      if (orderShipments.some((f) => same(f.trackingNumber, trackingNumber))) error("number_on_other_shipment", order, trackingNumber, newLines);
      else steps.push({ kind: "new_shipment", orderId: order.id, orderNumber: order.orderNumber, trackingNumber, items: newLines, testOrder: order.testOrder });
    }

    for (const [fulfillmentId, lines] of onShipment) {
      const shipment = orderShipments.find((f) => f.id === fulfillmentId)!;
      const others = shipment.itemIds.filter((id) => !groupIds.has(id));
      if (others.length) {
        const names = others.map((id) => itemById.get(id)).filter((i): i is PlanItem => !!i).map(label);
        error("shared_package", order, trackingNumber, lines.map((i) => stepItem(i)), names.length ? `(${names.join(", ")})` : undefined);
        continue;
      }
      steps.push({
        kind: shipment.trackingNumber ? "change_tracking" : "add_tracking",
        orderId: order.id,
        orderNumber: order.orderNumber,
        fulfillmentId,
        trackingNumber,
        previous: shipment.trackingNumber,
        items: lines.map((i) => stepItem(i)),
        testOrder: order.testOrder,
      });
    }
  }
  return steps;
}
