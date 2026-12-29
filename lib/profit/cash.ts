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

/** Easter Sunday (Gregorian), YYYY-MM-DD. */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(dayOfMonth).padStart(2, "0")}`;
}

/** Days Swedish banks do not pay out (weekdays only matter). */
export function swedishBankHolidays(year: number): Set<string> {
  const e = easter(year);
  let midsummerEve = `${year}-06-19`;
  while (weekday(midsummerEve) !== 5) midsummerEve = addDays(midsummerEve, 1);
  return new Set([
    `${year}-01-01`,
    `${year}-01-06`,
    addDays(e, -2), // långfredagen
    addDays(e, 1), // annandag påsk
    `${year}-05-01`,
    addDays(e, 39), // Kristi himmelsfärd
    `${year}-06-06`,
    midsummerEve,
    `${year}-12-24`,
    `${year}-12-25`,
    `${year}-12-26`,
    `${year}-12-31`,
  ]);
}

export function isBankDay(day: string): boolean {
  const w = weekday(day);
  return w !== 0 && w !== 6 && !swedishBankHolidays(Number(day.slice(0, 4))).has(day);
}

/** The day Shopify pays out an order: `businessDays` bank days after the order. Saturday,
 * Sunday and Monday orders count as Monday, so they are paid out together. */
export function payoutDay(orderDay: string, businessDays: number): string {
  let day = orderDay;
  while (weekday(day) === 0 || weekday(day) === 6) day = addDays(day, 1);
  let left = businessDays;
  while (left > 0) {
    day = addDays(day, 1);
    if (isBankDay(day)) left--;
  }
  return day;
}

/* ------------------------------------------------------------------ the calculation */

/** Extra on top of the calculated freight: the invoice showed one bag costing 110–185 RMB
 * (snitt 146), so the reserve uses the high end. */
export const FREIGHT_SAFETY = 0.25;

export type CashOrder = {
  id: string;
  orderNumber: string;
  day: string;
  payout: number; // what Shopify pays out for it, after fees
  purchase: number; // known purchase cost
  purchaseMissingUnits: number;
  freight: number; // calculated freight (docs/fraktberakning.md)
};

export type CashSettings = {
  balanceSek: number | null;
  balanceDate: string | null; // the day the balance was entered
  purchasedThrough: string | null; // every order up to and including this day is purchased
  freightPaidThrough: string | null; // the last paid freight invoice covered orders up to this day
  bufferSek: number;
  payoutBusinessDays: number;
};

export const DEFAULT_SETTINGS: Omit<CashSettings, "balanceSek" | "balanceDate" | "purchasedThrough" | "freightPaidThrough"> = {
  bufferSek: 10_000,
  payoutBusinessDays: 10,
};

export type CashPlan = {
  /** Why no amount can be shown yet; empty when the plan is complete. */
  blockers: string[];
  balance: number;
  unpurchased: { orders: number; known: number; missingUnits: number; missingReserve: number; total: number };
  freight: { orders: number; calculated: number; safety: number; total: number };
  buffer: number;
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
  if (!s.purchasedThrough) blockers.push("purchasedThrough");
  if (!s.freightPaidThrough) blockers.push("freightPaidThrough");

  const purchasedThrough = s.purchasedThrough ?? "0000-00-00";
  const freightPaidThrough = s.freightPaidThrough ?? "0000-00-00";
  const upToToday = orders.filter((o) => o.day <= today);

  // Orders the owner has not bought yet: their purchase still has to be paid.
  const notBought = upToToday.filter((o) => o.day > purchasedThrough);
  const perUnit = Math.max(0, fallbackUnitSek);
  const missingUnits = notBought.reduce((n, o) => n + o.purchaseMissingUnits, 0);
  const known = notBought.reduce((n, o) => n + o.purchase, 0);
  const missingReserve = missingUnits * perUnit;

  // Every order after the last paid freight invoice, shipped or not: its freight is still owed.
  const freightOwed = upToToday.filter((o) => o.day > freightPaidThrough);
  const calculated = freightOwed.reduce((n, o) => n + o.freight, 0);
  const safety = calculated * FREIGHT_SAFETY;

  const balance = s.balanceSek ?? 0;
  const buffer = Math.max(0, s.bufferSek);
  const reserved = known + missingReserve + calculated + safety + buffer;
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
    unpurchased: { orders: notBought.length, known, missingUnits, missingReserve, total: known + missingReserve },
    freight: { orders: freightOwed.length, calculated, safety, total: calculated + safety },
    buffer,
    left,
    takeOut,
    upcoming,
  };
}
