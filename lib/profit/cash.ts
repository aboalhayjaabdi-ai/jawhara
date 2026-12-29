/**
 * Vinstuttag: what the owner can safely take out of the business account (docs/vinstuttag.md).
 * Pure functions, no database, so the page and the tests use the same rules. Everything leans to
 * the safe side: a cost that is not known is counted high, never as 0.
 */
import { addDays } from "@/lib/stockholm-time";

/* ------------------------------------------------------------------ calendar */

function weekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay(); // 0 = Sunday
}

const isWeekend = (day: string) => weekday(day) === 0 || weekday(day) === 6;

/** The day the payout arrives: `weekdays` weekdays (Monday–Friday) after the order; public holidays
 * count as ordinary days. Saturday, Sunday and Monday orders count as Monday, so they arrive
 * together. The owner's dates (2026-12-29): 26–28 Dec → 7 Jan, 29 Dec → 8 Jan, 30 Dec → 11 Jan. */
export function payoutDay(orderDay: string, weekdays: number): string {
  let day = orderDay;
  while (isWeekend(day)) day = addDays(day, 1);
  let left = weekdays;
  while (left > 0) {
    day = addDays(day, 1);
    if (!isWeekend(day)) left--;
  }
  return day;
}

/** The weekday the owner buys an order in: three weekdays after it, Saturday and Sunday counting as
 * Monday (owner 2026-12-29): Saturday, Sunday and Monday → Thursday the same week, Tuesday → Friday,
 * Wednesday → Monday, Thursday → Tuesday, Friday → Wednesday. */
export function purchaseDay(orderDay: string): string {
  return payoutDay(orderDay, 3);
}

/* ------------------------------------------------------------------ the calculation */


export type CashOrder = {
  id: string;
  orderNumber: string;
  day: string;
  payout: number; // what Shopify pays out for it, after fees
  purchase: number; // known purchase cost
  purchaseMissingUnits: number;
  freight: number; // calculated freight (docs/fraktberakning.md)
  shippedOn: string | null; // Stockholm day of the first (not cancelled) shipment; null = not shipped
};

export type CashSettings = {
  balanceSek: number | null;
  balanceDate: string | null; // the day the balance was entered
  freightPaidThrough: string | null; // the last paid freight invoice covered orders up to this day
  payoutBusinessDays: number;
  invoiceDaysAfterShipping: number; // the freight invoice comes about this many days after shipping
};

export const DEFAULT_SETTINGS: Omit<CashSettings, "balanceSek" | "balanceDate" | "freightPaidThrough"> = {
  payoutBusinessDays: 8,
  invoiceDaysAfterShipping: 7,
};

export type CashPlan = {
  /** Why no amount can be shown yet; empty when the plan is complete. */
  blockers: string[];
  balance: number;
  unpurchased: { firstDay: string | null; orders: number; known: number; missingUnits: number; missingReserve: number; total: number };
  freight: { orders: number; total: number }; // exactly the freight the profit pages use
  /** Shipped, not invoiced yet: counted on a later Friday, once the invoice is due. Not reserved now. */
  freightLater: { orders: number; total: number; firstDue: string | null };
  left: number; // balance minus everything reserved
  takeOut: number; // left, rounded down to whole hundreds, never below 0
  upcoming: { day: string; orders: number; amount: number }[]; // payouts not yet received (estimate, not used above)
};

/**
 * @param fallbackUnitSek what one purchase unit without a known price is counted as: the page
 * passes the dearest price in the price list, so a missing price never makes the amount too big.
 */
export function cashPlan(orders: CashOrder[], s: CashSettings, today: string, fallbackUnitSek: number): CashPlan {
  const blockers: string[] = [];
  if (s.balanceSek == null || s.balanceDate !== today) blockers.push("balance");
  if (!s.freightPaidThrough) blockers.push("freightPaidThrough");

  const freightPaidThrough = s.freightPaidThrough ?? "0000-00-00";
  const upToToday = orders.filter((o) => o.day <= today);

  // Orders that have come in but are still to be bought by the owner's schedule: their purchase day
  // is after today (today's purchase counts as made, owner 2026-12-29). Updates by itself every day.
  const notBought = upToToday.filter((o) => purchaseDay(o.day) > today);
  const perUnit = Math.max(0, fallbackUnitSek);
  const missingUnits = notBought.reduce((n, o) => n + o.purchaseMissingUnits, 0);
  const known = notBought.reduce((n, o) => n + o.purchase, 0);
  const missingReserve = missingUnits * perUnit;

  // Freight is reserved once its invoice is due: shipped orders after the last paid invoice whose
  // shipment is at least `invoiceDaysAfterShipping` days old. More recent shipments are counted on
  // a later Friday, when their invoice comes (owner 2026-12-29).
  const unpaidShipped = upToToday.filter((o) => o.day > freightPaidThrough && o.shippedOn);
  const dueDay = (o: CashOrder) => addDays(o.shippedOn!, Math.max(0, s.invoiceDaysAfterShipping));
  const freightOwed = unpaidShipped.filter((o) => dueDay(o) <= today);
  const later = unpaidShipped.filter((o) => dueDay(o) > today);
  const freightTotal = freightOwed.reduce((n, o) => n + o.freight, 0);

  const balance = s.balanceSek ?? 0;
  const reserved = known + missingReserve + freightTotal;
  const left = balance - reserved;
  // Tax and VAT are left to the owner and their accountant (owner 2026-12-29).
  const takeOut = blockers.length || left <= 0 ? 0 : Math.floor(left / 100) * 100;

  const upcomingMap = new Map<string, { orders: number; amount: number }>();
  for (const o of upToToday) {
    const day = payoutDay(o.day, s.payoutBusinessDays);
    if (day <= today) continue;
    const cur = upcomingMap.get(day) ?? { orders: 0, amount: 0 };
    cur.orders++;
    cur.amount += o.payout;
    upcomingMap.set(day, cur);
  }
  const upcoming = [...upcomingMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, v]) => ({ day, ...v }));

  return {
    blockers,
    balance,
    unpurchased: { firstDay: notBought.map((o) => o.day).sort()[0] ?? null, orders: notBought.length, known, missingUnits, missingReserve, total: known + missingReserve },
    freight: { orders: freightOwed.length, total: freightTotal },
    freightLater: { orders: later.length, total: later.reduce((n, o) => n + o.freight, 0), firstDue: later.map(dueDay).sort()[0] ?? null },
    left,
    takeOut,
    upcoming,
  };
}
