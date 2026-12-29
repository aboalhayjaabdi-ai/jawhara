import { test } from "node:test";
import assert from "node:assert/strict";
import { cashPlan, payoutDay, purchaseDay, type CashOrder, type CashSettings } from "@/lib/profit/cash";

const near = (a: number, b: number, eps = 0.005) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

function o(id: string, day: string, purchase: number, freight: number, extra: Partial<CashOrder> = {}): CashOrder {
  return { id, orderNumber: `#${id}`, day, payout: 1000, purchase, purchaseMissingUnits: 0, freight, shippedOn: "2026-12-15", ...extra };
}

const TODAY = "2026-12-29";
const settings: CashSettings = {
  balanceSek: 50_000,
  balanceDate: TODAY,
  freightPaidThrough: "2026-12-14",
  payoutBusinessDays: 8,
  invoiceDaysAfterShipping: 7,
};

/* ------------------------------------------------------------------ calendar */

test("payout dates the owner gave: 26–28 Dec → 7 Jan, 29 Dec → 8 Jan, 30 Dec → 11 Jan", () => {
  for (const d of ["2026-12-26", "2026-12-27", "2026-12-28"]) assert.equal(payoutDay(d, 8), "2027-01-07");
  assert.equal(payoutDay("2026-12-29", 8), "2027-01-08");
  assert.equal(payoutDay("2026-12-30", 8), "2027-01-11");
});

test("an ordinary week: Monday → Thursday next week, Friday → Wednesday the week after", () => {
  assert.equal(payoutDay("2027-01-11", 8), "2027-01-21");
  assert.equal(payoutDay("2027-01-15", 8), "2027-01-27");
});

test("purchase day by the owner's schedule", () => {
  // Saturday, Sunday, Monday → Thursday the same week; Tuesday → Friday; Wednesday → Monday; Thursday → Tuesday; Friday → Wednesday
  for (const d of ["2027-01-09", "2027-01-10", "2027-01-11"]) assert.equal(purchaseDay(d), "2027-01-14");
  assert.equal(purchaseDay("2027-01-12"), "2027-01-15");
  assert.equal(purchaseDay("2027-01-13"), "2027-01-18");
  assert.equal(purchaseDay("2027-01-14"), "2027-01-19");
  assert.equal(purchaseDay("2027-01-15"), "2027-01-20");
});

test("purchases still to be made update every day", () => {
  const thu = o("t", "2026-12-24", 300, 0, { shippedOn: null }); // bought Tuesday 29 Dec
  assert.equal(cashPlan([thu], settings, "2026-12-29", 0).unpurchased.orders, 1); // today's purchase still counted
  assert.equal(cashPlan([thu], settings, "2026-12-30", 0).unpurchased.orders, 0);
});

/* ------------------------------------------------------------------ the amount */

test("reserves purchases still to be made and freight whose invoice has come; no buffer, no tax", () => {
  const orders = [
    o("a", "2026-12-10", 200, 236), // bought, freight paid
    o("b", "2026-12-20", 300, 236), // bought, freight unpaid
    o("c", "2026-12-26", 150, 94), // not bought, shipped, freight unpaid
    o("d", "2026-12-28", 400, 236), // not bought, freight unpaid
    o("e", "2026-12-28", 100, 500, { shippedOn: null }), // not shipped: no freight yet
    o("f", "2026-12-21", 0, 300, { shippedOn: "2026-12-25" }), // shipped 4 days ago: invoice not here yet
  ];
  const p = cashPlan(orders, settings, TODAY, 1500);
  assert.deepEqual(p.blockers, []);
  assert.equal(p.unpurchased.orders, 3);
  near(p.unpurchased.total, 650);
  assert.equal(p.freight.orders, 3);
  assert.equal(p.freightLater.orders, 1);
  near(p.freightLater.total, 300);
  assert.equal(p.freightLater.firstDue, "2027-01-01");
  near(p.freight.total, 566);
  const left = 50_000 - 650 - 566;
  near(p.left, left);
  assert.equal(p.takeOut, Math.floor(left / 100) * 100);
  assert.equal(p.takeOut % 100, 0);
});

test("freight is counted the day its invoice is due (7 days after shipping)", () => {
  const order = o("g", "2026-12-18", 0, 236, { shippedOn: "2026-12-22" });
  assert.equal(cashPlan([order], settings, "2026-12-28", 0).freight.orders, 0);
  assert.equal(cashPlan([order], settings, "2026-12-29", 0).freight.orders, 1);
});

test("a missing purchase price counts as the dearest price, never 0", () => {
  const p = cashPlan([o("c", "2026-12-26", 0, 0, { purchaseMissingUnits: 2 })], settings, TODAY, 1500);
  near(p.unpurchased.missingReserve, 3000);
  near(p.unpurchased.total, 3000);
});

test("no amount without today's balance or the freight date", () => {
  assert.equal(cashPlan([], { ...settings, balanceDate: "2026-12-28" }, TODAY, 0).takeOut, 0);
  assert.deepEqual(cashPlan([], { ...settings, balanceDate: "2026-12-28" }, TODAY, 0).blockers, ["balance"]);
  assert.deepEqual(cashPlan([], { ...settings, balanceSek: null }, TODAY, 0).blockers, ["balance"]);
  assert.deepEqual(cashPlan([], { ...settings, freightPaidThrough: null }, TODAY, 0).blockers, ["freightPaidThrough"]);
});

test("never a negative amount", () => {
  const p = cashPlan([o("d", "2026-12-28", 400, 236)], { ...settings, balanceSek: 500 }, TODAY, 0);
  assert.ok(p.left < 0);
  assert.equal(p.takeOut, 0);
});

test("orders after today are ignored; upcoming payouts are listed but not counted", () => {
  const p = cashPlan([o("b", "2026-12-28", 0, 0), o("x", "2026-12-30", 999, 999)], settings, TODAY, 0);
  assert.equal(p.unpurchased.orders, 1);
  assert.deepEqual(p.upcoming, [{ day: payoutDay("2026-12-28", 8), orders: 1, amount: 1000 }]);
  near(p.left, 50_000);
});
