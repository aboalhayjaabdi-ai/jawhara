/**
 * When the scheduled customer-service runs happen (Swedish time, owner's decision 2026-12-18):
 * Monday to Friday every hour 07-18, Saturday and Sunday every hour 10-15. Public holidays follow
 * the weekday they fall on. The schedule itself lives in the two scheduled tasks in Claude; this
 * copy only lets admin tell a missed run from a quiet night.
 */
export function isScheduledHour(at: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Stockholm", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const weekend = ["Sat", "Sun"].includes(parts.find((p) => p.type === "weekday")?.value ?? "");
  return weekend ? hour >= 10 && hour <= 15 : hour >= 7 && hour <= 18;
}

const HOUR = 3_600_000;

/** Scheduled runs that should have started since the last one (a run may start up to 15 minutes late). */
export function missedRuns(lastStartedAt: Date, now: Date): number {
  let missed = 0;
  for (let slot = Math.floor((now.getTime() - HOUR / 4) / HOUR) * HOUR; slot > lastStartedAt.getTime() && missed < 24; slot -= HOUR) {
    if (isScheduledHour(new Date(slot))) missed += 1;
  }
  return missed;
}
