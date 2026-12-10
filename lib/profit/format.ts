/** Number formatting for the profit views (safe in client components). */

export function sek(n: number, decimals = 0): string {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  return `${v.toLocaleString("sv-SE", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} kr`;
}

/** Whole kronor, with decimals only when the amount is small enough for them to matter. */
export function sekAuto(n: number): string {
  return Math.abs(n) < 100 && Math.round(n) !== n ? sek(n, 2) : sek(n);
}

export function pct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "–";
  return `${(n * 100).toLocaleString("sv-SE", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} %`;
}

export function shortDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" });
}

export function longDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("sv-SE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
