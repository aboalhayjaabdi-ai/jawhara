/** Calendar days in Swedish time. The server runs in UTC, so "today" and day boundaries must be
 * computed for Europe/Stockholm explicitly (01:00/02:00 UTC depending on DST). */
export const STOCKHOLM_TZ = "Europe/Stockholm";

/** YYYY-MM-DD of an instant, in Stockholm. */
export function stockholmDate(d: Date = new Date()): string {
  return d.toLocaleDateString("sv-SE", { timeZone: STOCKHOLM_TZ });
}

/** Adds whole calendar days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Milliseconds Stockholm is ahead of UTC at the given instant (3600000 or 7200000). */
function offsetMs(at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: STOCKHOLM_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - (at - (at % 1000));
}

/** The instant a Stockholm calendar day starts (local midnight), as a Date. */
export function stockholmDayStart(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - offsetMs(guess);
  return new Date(guess - offsetMs(first));
}
