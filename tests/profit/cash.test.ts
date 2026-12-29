import { test } from "node:test";
import assert from "node:assert/strict";
import { cashPlan, isBankDay, payoutDay, swedishBankHolidays, FREIGHT_SAFETY, type CashOrder, type CashSettings } from "@/lib/profit/cash";

const near = (a: number, b: number, eps = 0.005) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

function o(id: string, day: string, purchase: number, freight: number, extra: Partial<CashOrder> = {}): CashOrder {
  return { id, orderNumber: `#${id}`, day, payout: 1000, purchase, purchaseMissingUnits: 0, freight, ...extra };
}

const TODAY = "2026-12-29";
const settings: CashSettings = {
  balanceSek: 50_000,
  balanceDate: TODAY,
  purchasedThrough: "2026-12-24",
  freightPaidThrough: "2026-12-14",
  bufferSek: 10_000,
  payoutBusinessDays: 10,
};

/* ------------------------------------------------------------------ calendar */

test("Swedish bank holidays", () => {
  const h = swedishBankHolidays(2027);
  assert.ok(h.has("2027-03-26")); // långfredagen (påsk 28 mars)
  assert.ok(h.has("2027-03-29")); // annandag påsk
  assert.ok(h.has("2027-05-06")); // Kristi himmelsfärd
  assert.ok(h.has("2027-06-25")); // midsommarafton
  assert.ok(h.has("2027-12-31"));
  assert.equal(isBankDay("2027-01-06"), false);
  assert.equal(isBankDay("2027-01-09"), false); // lördag
  assert.equal(isBankDay("2027-01-07"), true);
});

test("payout: Saturday, Sunday and Monday orders are paid out the same day", () => {
  const mon = payoutDay("2027-01-11", 10);
  assert.equal(payoutDay("2027-01-09", 10), mon);
  assert.equal(payoutDay("2027-01-10", 10), mon);
  assert.equal(mon, "2027-01-25");
  assert.equal(payoutDay("2027-01-12", 10), "2027-01-26");
});

test("payout skips bank holidays", () => {
  // 30 dec, 4, 5, 7, 8, 11, 12, 13, 14, 15 jan (31 dec, 1 jan and 6 jan are closed)
  assert.equal(payoutDay("2026-12-29", 10), "2027-01-15");
});

/* ------------------------------------------------------------------ the amount */

test("reserves unbought purchases, all unpaid freight with margin and the buffer; no tax", () => {
  const orders = [
    o("a", "2026-12-10", 200, 236), // bought, freight paid
    o("b", "2026-12-20", 300, 236), // bought, freight unpaid
    o("c", "2026-12-26", 150, 94), // not bought, freight unpaid (not shipped)
    o("d", "2026-12-28", 400, 236), // not bought, freight unpaid
  ];
  const p = cashPlan(orders, settings, TODAY, 1500);
  assert.deepEqual(p.blockers, []);
  assert.equal(p.unpurchased.orders, 2);
  near(p.unpurchased.total, 550);
  assert.equal(p.freight.orders, 3);
  near(p.freight.calculated, 566);
  near(p.freight.total, 566 * (1 + FREIGHT_SAFETY));
  const left = 50_000 - 550 - 566 * (1 + FREIGHT_SAFETY) - 10_000;
  near(p.left, left);
  assert.equal(p.takeOut, Math.floor(left / 100) * 100);
  assert.equal(p.takeOut % 100, 0);
});

test("a missing purchase price counts as the dearest price, never 0", () => {
  const p = cashPlan([o("c", "2026-12-26", 0, 0, { purchaseMissingUnits: 2 })], settings, TODAY, 1500);
  near(p.unpurchased.missingReserve, 3000);
  near(p.unpurchased.total, 3000);
});

test("no amount without today's balance or the two dates", () => {
  assert.equal(cashPlan([], { ...settings, balanceDate: "2026-12-28" }, TODAY, 0).takeOut, 0);
  assert.deepEqual(cashPlan([], { ...settings, balanceDate: "2026-12-28" }, TODAY, 0).blockers, ["balance"]);
  assert.deepEqual(cashPlan([], { ...settings, balanceSek: null }, TODAY, 0).blockers, ["balance"]);
  assert.deepEqual(cashPlan([], { ...settings, freightPaidThrough: null }, TODAY, 0).blockers, ["freightPaidThrough"]);
  assert.deepEqual(cashPlan([], { ...settings, purchasedThrough: null }, TODAY, 0).blockers, ["purchasedThrough"]);
  assert.equal(cashPlan([], { ...settings, purchasedThrough: null }, TODAY, 0).takeOut, 0);
});

test("never a negative amount", () => {
  const p = cashPlan([o("d", "2026-12-28", 400, 236)], { ...settings, balanceSek: 5_000 }, TODAY, 0);
  assert.ok(p.left < 0);
  assert.equal(p.takeOut, 0);
});

test("orders after today are ignored; upcoming payouts are listed but not counted", () => {
  const p = cashPlan([o("b", "2026-12-28", 0, 0), o("x", "2026-12-30", 999, 999)], settings, TODAY, 0);
  assert.equal(p.unpurchased.orders, 1);
  assert.deepEqual(p.upcoming, [{ day: payoutDay("2026-12-28", 10), orders: 1, amount: 1000 }]);
  near(p.left, 50_000 - 10_000);
});
