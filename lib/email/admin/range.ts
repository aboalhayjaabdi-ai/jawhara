import { stockholmDateKey, stockholmDayStart } from "@/lib/email/system/format";

export const RANGE_OPTIONS = [
  ["today", "Idag"],
  ["yesterday", "Igår"],
  ["7d", "Senaste 7 dagarna"],
  ["30d", "Senaste 30 dagarna"],
  ["month", "Denna månad"],
  ["last_month", "Föregående månad"],
  ["all", "Totalt"],
  ["custom", "Eget intervall"],
] as const;
export type RangeKey = (typeof RANGE_OPTIONS)[number][0];

function addDays(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const isDateKey = (s: string | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** A date range in Swedish time. `to` is exclusive. */
export function resolveRange(key: string | undefined, fromParam?: string, toParam?: string, now = new Date()): { key: RangeKey; from: Date; to: Date; label: string } {
  const today = stockholmDateKey(now);
  const k = (RANGE_OPTIONS.some(([v]) => v === key) ? key : "30d") as RangeKey;
  const label = RANGE_OPTIONS.find(([v]) => v === k)![1];
  switch (k) {
    case "today":
      return { key: k, from: stockholmDayStart(today), to: stockholmDayStart(addDays(today, 1)), label };
    case "yesterday":
      return { key: k, from: stockholmDayStart(addDays(today, -1)), to: stockholmDayStart(today), label };
    case "7d":
      return { key: k, from: stockholmDayStart(addDays(today, -6)), to: stockholmDayStart(addDays(today, 1)), label };
    case "month":
      return { key: k, from: stockholmDayStart(`${today.slice(0, 7)}-01`), to: stockholmDayStart(addDays(today, 1)), label };
    case "last_month": {
      const firstThis = `${today.slice(0, 7)}-01`;
      const firstLast = `${addDays(firstThis, -1).slice(0, 7)}-01`;
      return { key: k, from: stockholmDayStart(firstLast), to: stockholmDayStart(firstThis), label };
    }
    case "all":
      return { key: k, from: new Date("2020-01-01T00:00:00Z"), to: stockholmDayStart(addDays(today, 1)), label };
    case "custom": {
      const from = isDateKey(fromParam) ? fromParam! : addDays(today, -29);
      const toKey = isDateKey(toParam) ? toParam! : today;
      const [a, b] = from <= toKey ? [from, toKey] : [toKey, from];
      return { key: k, from: stockholmDayStart(a), to: stockholmDayStart(addDays(b, 1)), label: `${a} – ${b}` };
    }
    default:
      return { key: "30d", from: stockholmDayStart(addDays(today, -29)), to: stockholmDayStart(addDays(today, 1)), label: "Senaste 30 dagarna" };
  }
}
