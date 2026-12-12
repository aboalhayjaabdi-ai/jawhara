import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTrackingNumber, planItemTracking, type PlanFulfillment, type PlanItem, type PlanOrder } from "@/lib/fulfillment/item-tracking-plan";

const order = (id: string, extra: Partial<PlanOrder> = {}): PlanOrder => ({ id, orderNumber: `#${id}`, financialStatus: "PAID", cancelled: false, hidden: false, testOrder: false, ...extra });
const item = (id: string, orderId: string, extra: Partial<PlanItem> = {}): PlanItem => ({ id, orderId, title: `Produkt ${id}`, variant: null, quantity: 1, fulfilledQuantity: 0, refundedQuantity: 0, ...extra });
const plan = (entries: [string, string][], items: PlanItem[], orders: PlanOrder[], fulfillments: PlanFulfillment[] = []) =>
  planItemTracking({ entries: entries.map(([orderItemId, trackingNumber]) => ({ orderItemId, trackingNumber })), items, orders, fulfillments });

test("normalizes tracking numbers", () => {
  assert.equal(normalizeTrackingNumber(" zs 2944-1138 299 "), "ZS29441138299");
  assert.equal(normalizeTrackingNumber("abc"), null);
  assert.equal(normalizeTrackingNumber("ZS29441138299!"), null);
});

test("same number on two products of an order = one new shipment; different numbers = two", () => {
  const items = [item("i1", "o1"), item("i2", "o1", { quantity: 2 }), item("i3", "o1")];
  const steps = plan([["i1", "ZS111111111"], ["i2", "zs111111111"], ["i3", "ZS222222222"]], items, [order("o1")]);
  assert.equal(steps.length, 2);
  assert.equal(steps[0].kind, "new_shipment");
  assert.deepEqual(steps[0].items.map((i) => [i.orderItemId, i.quantity]), [["i1", 1], ["i2", 2]]);
  assert.equal(steps[1].kind, "new_shipment");
  assert.equal(steps[1].trackingNumber, "ZS222222222");
});

test("shipped without a number: the number goes on that shipment; correcting a number is a change", () => {
  const items = [item("i1", "o1", { fulfilledQuantity: 1 }), item("i2", "o2", { fulfilledQuantity: 1 })];
  const f: PlanFulfillment[] = [
    { id: "f1", orderId: "o1", trackingNumber: null, itemIds: ["i1"] },
    { id: "f2", orderId: "o2", trackingNumber: "ZS000000000", itemIds: ["i2"] },
  ];
  const steps = plan([["i1", "ZS111111111"], ["i2", "ZS222222222"]], items, [order("o1"), order("o2")], f);
  assert.deepEqual(steps.map((s) => s.kind), ["add_tracking", "change_tracking"]);
  assert.equal((steps[1] as any).previous, "ZS000000000");
});

test("a shared package only changes when every product in it gets the same number", () => {
  const items = [item("i1", "o1", { fulfilledQuantity: 1 }), item("i2", "o1", { fulfilledQuantity: 1 })];
  const f: PlanFulfillment[] = [{ id: "f1", orderId: "o1", trackingNumber: null, itemIds: ["i1", "i2"] }];
  const bad = plan([["i1", "ZS111111111"]], items, [order("o1")], f);
  assert.equal(bad[0].kind, "error");
  assert.equal((bad[0] as any).code, "shared_package");
  const good = plan([["i1", "ZS111111111"], ["i2", "ZS111111111"]], items, [order("o1")], f);
  assert.equal(good.length, 1);
  assert.equal(good[0].kind, "add_tracking");
  assert.equal(good[0].items.length, 2);
});

test("unchanged, invalid, blocked orders and unknown lines are reported, never saved", () => {
  const items = [item("i1", "o1", { fulfilledQuantity: 1 }), item("i2", "o2"), item("i3", "o3"), item("i4", "o1", { refundedQuantity: 1 })];
  const f: PlanFulfillment[] = [{ id: "f1", orderId: "o1", trackingNumber: "ZS111111111", itemIds: ["i1"] }];
  const steps = plan(
    [["i1", "ZS111111111"], ["i2", "ZS222222222"], ["i3", "x"], ["nope", "ZS333333333"], ["i4", "ZS444444444"]],
    items,
    [order("o1"), order("o2", { cancelled: true }), order("o3")],
    f
  );
  const kinds = steps.map((s) => (s.kind === "error" ? s.code : s.kind)).sort();
  assert.deepEqual(kinds, ["invalid_tracking", "item_not_found", "nothing_left", "order_cancelled", "unchanged"]);
});

test("a number already on another package of the order is not used for a second shipment", () => {
  const items = [item("i1", "o1", { fulfilledQuantity: 1 }), item("i2", "o1")];
  const f: PlanFulfillment[] = [{ id: "f1", orderId: "o1", trackingNumber: "ZS111111111", itemIds: ["i1"] }];
  const steps = plan([["i2", "ZS111111111"]], items, [order("o1")], f);
  assert.equal((steps[0] as any).code, "number_on_other_shipment");
});

test("unpaid orders are blocked", () => {
  const steps = plan([["i1", "ZS111111111"]], [item("i1", "o1")], [order("o1", { financialStatus: "PENDING" })]);
  assert.equal((steps[0] as any).code, "order_unpaid");
});
