import { AI_CATEGORIES } from "@/lib/email/system/ai-categories";

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(AI_CATEGORIES.map(([k, l]) => [k, l]));
export const STATUS_LABEL: Record<string, string> = { open: "Öppen", pending: "Pågående", closed: "Avslutad" };
export const PRIORITY_LABEL: Record<string, string> = { low: "Låg", normal: "Normal", high: "Hög", urgent: "Brådskande" };
export const SENTIMENT_LABEL: Record<string, string> = { positive: "Positiv", neutral: "Neutral", negative: "Missnöjd", very_negative: "Mycket missnöjd" };
export const MESSAGE_STATUS_LABEL: Record<string, string> = {
  queued: "I kö",
  sent: "Skickat",
  delivered: "Levererat",
  delivery_delayed: "Försenat hos mottagaren",
  bounced: "Studsade",
  complained: "Spamklagomål",
  failed: "Misslyckades",
  test_blocked: "Stoppat av testläge",
  suppressed: "Spärrad adress",
  received: "Mottaget",
};
export const MESSAGE_STATUS_TONE: Record<string, "success" | "warning" | "critical" | "info" | "neutral"> = {
  delivered: "success",
  sent: "info",
  received: "info",
  queued: "neutral",
  delivery_delayed: "warning",
  test_blocked: "warning",
  suppressed: "warning",
  bounced: "critical",
  complained: "critical",
  failed: "critical",
};
export const SENT_BY_LABEL: Record<string, string> = { automation: "Automatiskt", manual: "Manuellt", ai: "AI", system: "System", test: "Test", customer: "Kund" };
export const JOB_STATUS_LABEL: Record<string, string> = {
  pending: "Schemalagt",
  processing: "Skickas",
  sent: "Skickat",
  test_blocked: "Stoppat av testläge",
  skipped: "Hoppades över",
  failed: "Misslyckades",
  cancelled: "Avbrutet",
};

export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }) === now.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
  return sameDay
    ? d.toLocaleTimeString("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm", day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "medium", timeStyle: "short" });
}
