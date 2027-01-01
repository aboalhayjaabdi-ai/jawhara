import type { BadgeTone } from "@/components/admin/ui";

const OPTION: Record<string, string> = {
  pay_now: "Betala direkt", pay_later: "Faktura", pay_with_financing: "Finansiering", pay_in_installments: "Delbetalning",
};
export function optionLabel(r: { option: string | null; method: string | null }): string {
  if (r.option) return OPTION[r.option] ? `${OPTION[r.option]} (${r.option})` : r.option;
  return r.method === "klarna" ? "Klarna, okänt alternativ" : r.method ?? "–";
}

const STATUS: Record<string, [string, BadgeTone]> = {
  pending: ["Väntar", "warning"], approved: ["Godkänd", "success"], not_klarna: ["Inte Klarna", "neutral"], rejected: ["Nekad", "critical"],
  manual_review: ["Manuell granskning", "warning"], skipped: ["Hoppades över", "neutral"], simulated: ["Simulerad", "info"], not_needed: ["Behövs inte", "neutral"],
  requested: ["Begärd", "warning"], captured: ["Genomförd", "success"], failed: ["Misslyckades", "critical"], confirmed: ["Bekräftad", "success"],
  held: ["Blockerad", "warning"], released: ["Tillåten", "success"], not_possible: ["Kan inte blockeras", "neutral"], voided: ["Auktorisering hävd", "success"],
  completed: ["Återbetald", "success"], created: ["Skapad", "success"], sending: ["Skickas", "warning"], sent: ["Skickat", "success"], uncertain: ["Osäkert", "critical"],
};
/** null = inget att visa. */
export const statusLabel = (s: string): { label: string; tone: BadgeTone } | null => (s === "none" ? null : { label: STATUS[s]?.[0] ?? s, tone: STATUS[s]?.[1] ?? "neutral" });

/** På en avbruten order betyder "none" att Shopify ännu inte har visat någon återbetalning. */
export const refundLabel = (r: { refund_status: string; cancel_status: string }) =>
  r.refund_status === "none" && r.cancel_status === "confirmed" ? { label: "Inväntas", tone: "warning" as BadgeTone } : r.refund_status === "pending" ? { label: "Pågår", tone: "warning" as BadgeTone } : statusLabel(r.refund_status);
