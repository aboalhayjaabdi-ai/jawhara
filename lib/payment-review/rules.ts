// The fixed decision rules of the Klarna control (docs/klarna-kontroll.md). Pure: no database, no
// network, so every rule is unit-tested (tests/payment-review). The lists are constants on purpose:
// changing what is accepted is a code change, never a setting.

/** Accepted Klarna options (Stripe's payment_method_category, which is what Shopify Payments stores). */
export const ACCEPTED_KLARNA = ["pay_now", "pay_later"] as const;
/** Known Klarna options that are not accepted. Any OTHER value is not known, hence not verified: a
 * person decides (never an automatic cancellation on a word we do not recognise). */
export const DENIED_KLARNA = ["pay_with_financing", "pay_in_installments", "pay_over_time"] as const;

export const KLARNA_LABELS: Record<string, string> = {
  pay_now: "Betala direkt",
  pay_later: "Faktura, 30 dagar",
  pay_with_financing: "Finansiering",
  pay_in_installments: "Delbetalning",
  pay_over_time: "Delbetalning över tid",
};

/** How long a payment may stay unreadable before a person has to look at it. */
export const VERIFY_WINDOW_MS = 30 * 60 * 1000;

export type Tx = {
  id: string;
  kind: string | null;
  status: string | null;
  gateway: string | null;
  paymentMethodName: string | null;
  paymentDetailsType: string | null;
  receipt: unknown;
  authorizationExpiresAt: string | null;
};

export type Method = "klarna" | "other" | "unknown" | "none";
export type Classification = {
  method: Method;
  methodName: string | null;
  category: string | null;
  /** The payment itself has not finished yet. */
  paymentPending: boolean;
  evidence: { gateway: string | null; paymentDetailsType: string | null; paymentMethodName: string | null; receiptType: string | null; categoryPaths: string[]; categories: string[] };
};

/** receiptJson is a JSON scalar: normally an object, sometimes JSON text. */
export function parseReceipt(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

type Found = { type: string | null; categories: { path: string; value: string }[]; otherTypes: string[] };

/** Every payment_method_details in a receipt, wherever the charge sits (the receipt is a charge, or
 * a payment intent holding charges). */
export function readReceipt(raw: unknown): Found {
  const out: Found = { type: null, categories: [], otherTypes: [] };
  const visit = (node: unknown, path: string, depth: number) => {
    if (!node || typeof node !== "object" || depth > 8) return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const p = path ? `${path}.${key}` : key;
      if (key === "payment_method_details" && value && typeof value === "object") {
        const d = value as Record<string, unknown>;
        const type = typeof d.type === "string" ? d.type.toLowerCase() : d.klarna ? "klarna" : null;
        if (type === "klarna") {
          out.type = "klarna";
          const c = (d.klarna as Record<string, unknown> | null | undefined)?.payment_method_category;
          if (typeof c === "string" && c.trim()) out.categories.push({ path: `${p}.klarna.payment_method_category`, value: c.trim().toLowerCase() });
        } else if (type) out.otherTypes.push(type);
      } else visit(value, p, depth + 1);
    }
  };
  visit(parseReceipt(raw), "", 0);
  if (!out.type && out.otherTypes.length) out.type = out.otherTypes[0];
  return out;
}

const PAYING = new Set(["SALE", "AUTHORIZATION", "CAPTURE"]);
const WAITING = new Set(["PENDING", "AWAITING_RESPONSE"]);
const isKlarna = (s: string | null | undefined) => !!s && s.toLowerCase().includes("klarna");

/** Which payment method an order was paid with, from its transactions. Failed attempts are ignored:
 * a customer who first tried one option and then paid with another is judged on the paid one. */
export function classify(transactions: Tx[]): Classification {
  const paying = transactions.filter((t) => PAYING.has(t.kind ?? ""));
  const good = paying.filter((t) => t.status === "SUCCESS");
  const waiting = paying.filter((t) => WAITING.has(t.status ?? ""));
  const used = good.length ? good : waiting;

  const read = used.map((t) => ({ t, r: readReceipt(t.receipt) }));
  const klarna = read.filter(({ t, r }) => r.type === "klarna" || isKlarna(t.paymentMethodName) || isKlarna(t.gateway));
  const shown = (klarna[0] ?? read[0]) as (typeof read)[number] | undefined;
  const evidence: Classification["evidence"] = {
    gateway: shown?.t.gateway ?? null,
    paymentDetailsType: shown?.t.paymentDetailsType ?? null,
    paymentMethodName: shown?.t.paymentMethodName ?? null,
    receiptType: shown?.r.type ?? null,
    categoryPaths: [...new Set(klarna.flatMap(({ r }) => r.categories.map((c) => c.path)))],
    categories: [...new Set(klarna.flatMap(({ r }) => r.categories.map((c) => c.value)))],
  };
  const paymentPending = !good.length && waiting.length > 0;
  if (!used.length) return { method: "none", methodName: null, category: null, paymentPending: false, evidence };
  if (klarna.length) {
    // Two different answers in the same order is no answer.
    const category = evidence.categories.length === 1 ? evidence.categories[0] : null;
    return { method: "klarna", methodName: "Klarna", category, paymentPending, evidence };
  }
  // "Other" needs positive evidence. Shopify Payments carries Klarna too, so its name alone says nothing.
  const named = (x: (typeof read)[number]) => !!(x.t.paymentMethodName || x.r.type || (x.t.gateway && x.t.gateway !== "shopify_payments"));
  const method: Method = read.every(named) ? "other" : "unknown";
  return { method, methodName: shown?.t.paymentMethodName ?? shown?.r.type ?? shown?.t.gateway ?? null, category: null, paymentPending, evidence };
}

export type Decision = "pending" | "approved" | "denied" | "manual_review" | "not_applicable";

/** `ageMs`: time since the order was placed. */
export function decide(c: Classification, ageMs: number): { decision: Decision; reason: string } {
  const unreadable = (reason: string) => (ageMs < VERIFY_WINDOW_MS ? { decision: "pending" as const, reason } : { decision: "manual_review" as const, reason });
  if (c.method === "other") return { decision: "not_applicable", reason: "other_method" };
  if (c.method === "none") return { decision: "not_applicable", reason: "no_payment" };
  if (c.method === "unknown") return unreadable("method_unverified");
  if (c.evidence.categories.length > 1) return { decision: "manual_review", reason: "conflicting_categories" };
  if (!c.category) return unreadable("category_missing");
  if ((ACCEPTED_KLARNA as readonly string[]).includes(c.category)) return c.paymentPending ? { decision: "pending", reason: "payment_pending" } : { decision: "approved", reason: "klarna_accepted" };
  if ((DENIED_KLARNA as readonly string[]).includes(c.category)) return c.paymentPending ? { decision: "pending", reason: "payment_pending" } : { decision: "denied", reason: "klarna_not_accepted" };
  return { decision: "manual_review", reason: "category_unknown" };
}

export const REASON_LABELS: Record<string, string> = {
  other_method: "Annan betalmetod än Klarna, påverkas inte",
  no_payment: "Ingen betalning att granska",
  method_unverified: "Shopify visar inte vilken betalmetod som användes",
  category_missing: "Betald med Klarna, men Shopify visar inte vilket alternativ",
  conflicting_categories: "Shopify visar två olika Klarna-alternativ på samma order",
  category_unknown: "Okänt Klarna-alternativ",
  payment_pending: "Betalningen är inte klar än",
  klarna_accepted: "Godkänt Klarna-alternativ",
  klarna_not_accepted: "Klarna-alternativet accepteras inte",
  already_shipped: "Ordern är redan skickad och avbryts inte automatiskt",
  admin_approved: "Godkänd manuellt",
  admin_denied: "Nekad manuellt",
};
