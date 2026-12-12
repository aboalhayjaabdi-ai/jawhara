import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTrackingText, type ParseOrder } from "@/lib/fulfillment/parse-tracking-text";

const orders: ParseOrder[] = [
  {
    orderNumber: "#9010189",
    items: [
      { id: "a1", title: "Amira väska", variant: "Svart", needsTracking: true },
      { id: "a2", title: "Lina plånbok", variant: "Beige", needsTracking: true },
    ],
  },
  { orderNumber: "#9010179", items: [{ id: "b1", title: "Love örhänge", variant: null, needsTracking: true }] },
  { orderNumber: "#SE112739", items: [{ id: "d1", title: "Millie väska", variant: null, needsTracking: true }] },
  {
    orderNumber: "#9010169",
    items: [
      { id: "c1", title: "Daria väska", variant: "Brun", needsTracking: false },
      { id: "c2", title: "Daria väska", variant: "Svart", needsTracking: true },
    ],
  },
];
const map = (r: ReturnType<typeof parseTrackingText>) => Object.fromEntries(r.assignments.map((a) => [a.orderItemId, a.trackingNumber]));

test("one number for an order goes to every product still without a number", () => {
  const r = parseTrackingText("#9010189 ZS29441138299\n9010179 4PX3003517246432CN", orders);
  assert.deepEqual(map(r), { a1: "ZS29441138299", a2: "ZS29441138299", b1: "4PX3003517246432CN" });
  assert.equal(r.warnings.length, 0);
});

test("products are matched by their words, before or after the number, Swedish letters folded", () => {
  const r = parseTrackingText("9010189: plånbok ZS111111111, vaska ZS222222222", orders);
  assert.deepEqual(map(r), { a2: "ZS111111111", a1: "ZS222222222" });
  const r2 = parseTrackingText("#9010189\nZS111111111 väska\nZS222222222 plånbok", orders);
  assert.deepEqual(map(r2), { a1: "ZS111111111", a2: "ZS222222222" });
});

test("several numbers without words are given in product order", () => {
  const r = parseTrackingText("#9010189 ZS111111111 ZS222222222", orders);
  assert.deepEqual(map(r), { a1: "ZS111111111", a2: "ZS222222222" });
});

test("only products still missing a number are filled", () => {
  const r = parseTrackingText("#9010169 YT1234567890", orders);
  assert.deepEqual(map(r), { c2: "YT1234567890" });
});

test("order header lines apply to the lines below, Chinese punctuation works", () => {
  const r = parseTrackingText("订单 #9010179：\n4PX3003517246432CN", orders);
  assert.deepEqual(map(r), { b1: "4PX3003517246432CN" });
});

test("warnings: unknown order, number without order, extra number, unassigned", () => {
  const r = parseTrackingText("ZS999999999\n#1234567 ZS888888888\n#9010179 ZS111111111 ZS222222222", orders);
  const kinds = r.warnings.map((w) => w.kind).sort();
  assert.deepEqual(kinds, ["extra_number", "no_order", "unknown_order"]);
  assert.deepEqual(map(r), { b1: "ZS111111111" });
  const r2 = parseTrackingText("#9010189 väska ZS111111111", orders);
  assert.deepEqual(map(r2), { a1: "ZS111111111" });
  assert.deepEqual(r2.warnings, [{ kind: "unassigned", orderNumber: "#9010189", count: 1 }]);
});

test("orders with a store prefix, with or without # and prefix", () => {
  assert.deepEqual(map(parseTrackingText("SE112739 ZS29441138299", orders)), { d1: "ZS29441138299" });
  assert.deepEqual(map(parseTrackingText("112739: ZS29441138299", orders)), { d1: "ZS29441138299" });
  const r = parseTrackingText("SE999999 ZS29441138299", orders);
  assert.equal(r.assignments.length, 0);
  assert.deepEqual(r.warnings, [{ kind: "unknown_order", value: "#SE999999" }]);
});
