/**
 * Swedish display labels + pill tone for the two real order status fields (financial_status,
 * fulfillment_status). financial_status values are inconsistently cased in the data (Shopify sync
 * writes lowercase e.g. "paid", the refund action writes uppercase e.g. "REFUNDED") -- normalized
 * via toLowerCase() here rather than "fixed" at the source, which is out of scope. Reuses the exact
 * Swedish vocabulary already used elsewhere in the admin (order export's "Avbruten", the hide
 * button's "Borttagen", the fulfillment i18n dictionary's "Fulfilled"/"Delvis fulfilled"/
 * "Ej fulfilled") instead of inventing new terms.
 */

export type StatusTone = "success" | "warning" | "neutral" | "danger";

export function financialStatusLabel(status: string | null, cancelledAt?: string | null): { label: string; tone: StatusTone } {
  if (cancelledAt) return { label: "Avbruten", tone: "danger" };
  switch ((status ?? "").toLowerCase()) {
    case "paid":
      // Shopify's convention: the normal, nothing-to-do states are neutral grey; color is reserved
      // for states that need attention (unpaid, unfulfilled) or went wrong (cancelled).
      return { label: "Betald", tone: "neutral" };
    case "partially_paid":
      return { label: "Delvis betald", tone: "warning" };
    case "pending":
      return { label: "Väntar på betalning", tone: "warning" };
    case "authorized":
      return { label: "Reserverad", tone: "warning" };
    case "refunded":
      return { label: "Återbetald", tone: "neutral" };
    case "partially_refunded":
      return { label: "Delvis återbetald", tone: "neutral" };
    case "voided":
      return { label: "Makulerad", tone: "neutral" };
    case "expired":
      return { label: "Utgången", tone: "neutral" };
    default:
      return { label: status || "—", tone: "neutral" };
  }
}

export function fulfillmentStatusLabel(status: string | null): { label: string; tone: StatusTone } {
  switch ((status ?? "").toUpperCase()) {
    case "FULFILLED":
      return { label: "Fulfilled", tone: "neutral" };
    case "PARTIALLY_FULFILLED":
      return { label: "Delvis fulfilled", tone: "warning" };
    case "IN_PROGRESS":
      return { label: "Pågående", tone: "warning" };
    case "UNFULFILLED":
    case "":
      return { label: "Ej fulfilled", tone: "warning" };
    case "FULFILLMENT_NOT_REQUIRED":
      return { label: "Leverans krävs ej", tone: "neutral" };
    default:
      return { label: status || "—", tone: "neutral" };
  }
}

/** Full badge class (app/admin/admin.css `.adm-badge` + tone) for a status pill. */
export const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  success: "adm-badge adm-badge-dot adm-badge-success",
  warning: "adm-badge adm-badge-dot adm-badge-warning",
  neutral: "adm-badge adm-badge-dot",
  danger: "adm-badge adm-badge-dot adm-badge-critical",
};

/** A single fulfillment (shipment) row's status. */
export function shipmentStatusLabel(status: string | null): { label: string; tone: StatusTone } {
  switch ((status ?? "").toUpperCase()) {
    case "SUCCESS":
    case "FULFILLED":
      return { label: "Skickad", tone: "neutral" };
    case "CANCELLED":
      return { label: "Avbruten", tone: "danger" };
    case "OPEN":
    case "PENDING":
      return { label: "Pågående", tone: "warning" };
    case "FAILURE":
    case "ERROR":
      return { label: "Misslyckades", tone: "danger" };
    default:
      return { label: status || "—", tone: "neutral" };
  }
}

/** Payment transaction labels (kind/status/gateway are stored in mixed case by Shopify vs Stripe). */
export function paymentLabels(kind: string | null, status: string | null, gateway: string | null) {
  const k = (kind ?? "").toLowerCase();
  const st = (status ?? "").toLowerCase();
  const g = (gateway ?? "").toLowerCase();
  return {
    kind: k === "refund" ? "Återbetalning" : k === "sale" || k === "capture" ? "Betalning" : k === "authorization" ? "Reservation" : kind || "Transaktion",
    status:
      st === "success" || st === "succeeded"
        ? { label: "Lyckades", tone: "neutral" as StatusTone }
        : st === "pending"
          ? { label: "Väntar", tone: "warning" as StatusTone }
          : st === "failure" || st === "failed" || st === "error"
            ? { label: "Misslyckades", tone: "danger" as StatusTone }
            : { label: status || "—", tone: "neutral" as StatusTone },
    gateway: g === "shopify_payments" ? "Shopify Payments" : g === "stripe" ? "Stripe" : g === "bogus" ? "Testbetalning" : g === "manual" ? "Manuell" : gateway || null,
  };
}
