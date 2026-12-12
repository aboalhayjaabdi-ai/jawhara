import type { McpServerDef, ToolDef } from "@/lib/email/claude/mcp";
import type { PlanStep } from "@/lib/fulfillment/item-tracking-plan";

/**
 * The owner's freight connector for Claude (/api/mcp/frakt): the owner (or freight staff) writes
 * tracking numbers to Claude in their own words -- per product, per order, for a period -- and
 * Claude puts each number under the right product, through exactly the same path as admin →
 * Ordrar → Spårningsnummer. Separate from the customer-service connector (/api/mcp), so the
 * scheduled customer-service task, which reads untrusted customer e-mail, never has these tools.
 *
 * Kept free of database imports (definitions and formatting only) so it can be unit tested.
 */

export const FRAKT_SERVER: McpServerDef = {
  info: { name: "jawhara-frakt", title: "Jawhara frakt – spårningsnummer", version: "1.0.0" },
  instructions: [
    "Jawharas fraktkoppling: lägger in spårningsnummer under varje produkt i ordrarna.",
    "Arbetsgång:",
    "1. Hämta ordrarna med orders_for_tracking: en period (from/to, YYYY-MM-DD, svensk tid) eller de ordernummer som nämns.",
    "2. Para ihop varje spårningsnummer med rätt produkt (item_id) utifrån det användaren skrev: ordernummer, produktnamn, färg, ordning. Ett nummer för en hel order gäller alla dess produkter som saknar nummer. Gissa aldrig: är det oklart vilken produkt ett nummer hör till, fråga.",
    "3. Kör preview_tracking och visa en kort sammanställning per order: varje produkt med sitt spårningsnummer och vad som händer (ny leverans, läggs på leveransen, ändras, redan inlagt, kan inte sparas och varför).",
    "4. Spara med save_tracking först när användaren har bekräftat sammanställningen. Kunden får fraktmejlet med numret när ett nummer läggs in första gången (inte testordrar); en ändring skickar inget nytt mejl.",
    "5. Visa resultatet ordnat per order, med spårningsnumret tydligt under varje produkt. Nämn det som inte sparades och varför.",
  ].join("\n"),
  internalErrorText: "Internt fel i Jawhara-kopplingen. Försök igen om en stund, eller lägg in numren i admin → Ordrar → Spårningsnummer.",
  tools: [] as ToolDef[],
};

const entriesSchema = {
  type: "array",
  minItems: 1,
  maxItems: 300,
  description: "Ett spårningsnummer per produkt. Produkter i samma order med samma nummer räknas som ett paket.",
  items: {
    type: "object",
    properties: {
      item_id: { type: "string", description: "item_id för produkten, från orders_for_tracking" },
      tracking_number: { type: "string", description: "Spårningsnumret, t.ex. ZS29441138299 eller 4PX3003517246432CN" },
    },
    required: ["item_id", "tracking_number"],
    additionalProperties: false,
  },
};

FRAKT_SERVER.tools = [
  {
    name: "orders_for_tracking",
    title: "Ordrar och spårningsnummer",
    description:
      "Ordrar med varje produkt (item_id, namn, variant, antal) och spårningsnumret produkten redan har. Ange en period (from/to) eller order_numbers. Utan något: de senaste 14 dagarna. show 'missing' (standard för perioder) visar bara ordrar där någon produkt saknar nummer.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Första dag, YYYY-MM-DD (svensk tid)" },
        to: { type: "string", description: "Sista dag, YYYY-MM-DD (svensk tid)" },
        order_numbers: { type: "array", items: { type: "string" }, maxItems: 200, description: "Ordernummer, t.ex. #9010189 eller 9010189" },
        show: { type: "string", enum: ["missing", "all"] },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "preview_tracking",
    title: "Förhandsgranska spårningsnummer",
    description: "Visar vad som händer om numren sparas, per order och produkt. Sparar ingenting.",
    inputSchema: { type: "object", properties: { entries: entriesSchema }, required: ["entries"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "save_tracking",
    title: "Spara spårningsnummer",
    description:
      "Sparar spårningsnumren under produkterna (samma som admin → Ordrar → Spårningsnummer): registrerar leveransen i Shopify och Jawhara, startar spårningen och skickar kundens fraktmejl när ett nummer läggs in första gången. Bara efter att användaren har bekräftat förhandsgranskningen.",
    inputSchema: { type: "object", properties: { entries: entriesSchema }, required: ["entries"], additionalProperties: false },
    annotations: { destructiveHint: false, idempotentHint: true },
  },
];

const KIND_TEXT: Record<PlanStep["kind"], string> = {
  new_shipment: "ny leverans",
  add_tracking: "läggs på befintlig leverans (skickad utan nummer)",
  change_tracking: "numret ändras",
  unchanged: "redan inlagt",
  error: "kan inte sparas",
};

const OUTCOME_TEXT: Record<string, string> = {
  saved: "sparad",
  pending: "sparad, slutförs automatiskt inom några minuter",
  unchanged: "redan inlagt",
  failed: "inte sparad",
};

/** A step as Claude reads it: order, number, what happens, products. */
export function stepForClaude(s: PlanStep & { outcome?: string; customerNotified?: boolean; detail?: string }) {
  return {
    order_number: s.orderNumber,
    tracking_number: s.trackingNumber,
    action: KIND_TEXT[s.kind],
    ...(s.kind === "change_tracking" ? { previous_tracking_number: s.previous } : {}),
    ...(s.outcome ? { result: OUTCOME_TEXT[s.outcome] ?? s.outcome } : {}),
    ...(s.customerNotified ? { customer_email_sent: true } : {}),
    ...(s.kind === "error" ? { reason: s.message } : {}),
    ...(s.detail ? { detail: s.detail } : {}),
    ...("testOrder" in s && s.testOrder ? { test_order: true } : {}),
    products: s.items.map((i) => ({ item_id: i.orderItemId, title: i.title, variant: i.variant, quantity: i.quantity })),
  };
}

export class FraktToolError extends Error {}

export function readEntries(raw: unknown): { orderItemId: string; trackingNumber: string }[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new FraktToolError("entries saknas: ange item_id och tracking_number per produkt.");
  if (raw.length > 300) throw new FraktToolError("Högst 300 produkter per anrop.");
  return raw.map((e: any, idx: number) => {
    const id = typeof e?.item_id === "string" ? e.item_id.trim() : "";
    const num = typeof e?.tracking_number === "string" ? e.tracking_number : "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new FraktToolError(`entries[${idx}].item_id är inte ett item_id från orders_for_tracking.`);
    if (!num.trim()) throw new FraktToolError(`entries[${idx}].tracking_number saknas.`);
    return { orderItemId: id, trackingNumber: num };
  });
}
