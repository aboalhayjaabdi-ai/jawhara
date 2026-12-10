import { supabaseService } from "@/lib/supabase/service-client";
import { loadOrderContext, orderVars, type OrderContext } from "@/lib/email/system/order-context";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { firstNameOf, formatDate, formatSek } from "@/lib/email/system/format";
import type { EmailItem } from "@/lib/email/system/design";
import type { AutomationHandler, JobRow, PrepareResult } from "@/lib/email/system/types";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/returns.ts must never be imported into client code");
}

export type SupportCase = {
  id: string;
  kind: "return" | "complaint" | "exchange";
  order_id: string | null;
  conversation_id: string | null;
  customer_email: string;
  customer_name: string | null;
  status: string;
  reference: string | null;
  reason: string | null;
  items: Array<{ orderItemId: string; quantity: number }>;
  return_tracking_number: string | null;
  replacement_tracking_number: string | null;
  replacement_carrier: string | null;
  refund_amount: number | null;
  refund_kind: string | null;
  return_deadline: string | null;
  instructions_sent_at: string | null;
  received_at: string | null;
  closed_at: string | null;
};

/** Where returns go and how. Kept in the return_approved automation's config (E-post → Automatiseringar). */
export async function returnInstructions(): Promise<{ address: string; instructions: string } | null> {
  const state = await getAutomationState("return_approved");
  const address = String(state?.config?.returnAddress ?? "").trim();
  const instructions = String(state?.config?.returnInstructions ?? "").trim();
  if (!address) return null;
  return { address, instructions };
}

async function loadCase(job: JobRow): Promise<{ c: SupportCase; ctx: OrderContext | null } | { skip: string }> {
  const caseId = job.payload?.caseId;
  if (!caseId) return { skip: "Inget ärende kopplat" };
  const { data } = await supabaseService.from("support_cases").select("*").eq("id", caseId).maybeSingle();
  if (!data) return { skip: "Ärendet finns inte längre" };
  const c = data as SupportCase;
  const ctx = c.order_id ? await loadOrderContext(c.order_id) : null;
  return { c, ctx };
}

function caseItems(c: SupportCase, ctx: OrderContext | null): EmailItem[] {
  if (!ctx) return [];
  const wanted = new Map((c.items ?? []).map((i) => [i.orderItemId, i.quantity]));
  if (!wanted.size) return [];
  const out: EmailItem[] = [];
  ctx.itemRows.forEach((r, idx) => {
    const q = wanted.get(r.id);
    if (q && ctx.items[idx]) out.push({ ...ctx.items[idx], qty: q });
  });
  return out;
}

function vars(c: SupportCase, ctx: OrderContext | null) {
  const base = ctx ? orderVars(ctx) : { firstName: firstNameOf(c.customer_name), customerName: c.customer_name };
  return {
    ...base,
    firstName: (base as any).firstName ?? firstNameOf(c.customer_name),
    caseReference: c.reference,
    returnDeadline: c.return_deadline ? formatDate(c.return_deadline) : null,
    refundAmount: c.refund_amount !== null && c.refund_amount !== undefined ? formatSek(c.refund_amount) : null,
  };
}

function caseHandler(
  templateKey: string,
  opts: {
    allowedStatuses?: string[];
    facts?: (c: SupportCase) => Array<[string, string | null | undefined]>;
    message?: (c: SupportCase, job: JobRow) => Promise<string | { skip: string } | null>;
    items?: boolean;
    after?: (c: SupportCase) => Promise<void>;
  } = {}
): AutomationHandler {
  return {
    async prepare(job) {
      const loaded = await loadCase(job);
      if ("skip" in loaded) return loaded;
      const { c, ctx } = loaded;
      if (opts.allowedStatuses && !opts.allowedStatuses.includes(c.status)) return { skip: `Ärendet har status "${c.status}"` };
      let messageText: string | null = null;
      if (opts.message) {
        const m = await opts.message(c, job);
        if (m && typeof m === "object") return m;
        messageText = m;
      }
      const result: PrepareResult = {
        to: c.customer_email,
        templateKey,
        orderId: c.order_id,
        conversationId: c.conversation_id,
        data: {
          vars: vars(c, ctx),
          facts: [["Ärende", c.reference], ...(opts.facts?.(c) ?? [])],
          items: opts.items ? caseItems(c, ctx) : [],
          messageText,
          shipments: c.replacement_tracking_number ? [{ trackingNumber: c.replacement_tracking_number, carrier: c.replacement_carrier }] : [],
          buttonUrl: ctx?.trackingPageUrl ?? null,
        },
        after: opts.after ? async () => opts.after!(c) : undefined,
      };
      return result;
    },
  };
}

const instructionsMessage = async (c: SupportCase): Promise<string | { skip: string }> => {
  const r = await returnInstructions();
  if (!r) return { skip: "Returadress saknas – fyll i den under E-post → Automatiseringar → Retur godkänd" };
  const lines = [r.instructions, `Returadress:\n${r.address}`, c.reference ? `Märk paketet med ärendenummer ${c.reference}.` : ""].filter(Boolean);
  return lines.join("\n\n");
};

const markInstructionsSent = async (c: SupportCase) => {
  await supabaseService
    .from("support_cases")
    .update({ instructions_sent_at: new Date().toISOString(), status: c.status === "approved" ? "instructions_sent" : c.status, updated_at: new Date().toISOString() })
    .eq("id", c.id)
    .is("instructions_sent_at", null);
};

const deadline = (c: SupportCase): Array<[string, string | null]> => [["Sista dag att skicka returen", c.return_deadline ? formatDate(c.return_deadline) : null]];

export const RETURN_HANDLERS: Record<string, AutomationHandler> = {
  return_requested: caseHandler("return_requested", { items: true, facts: (c) => [["Anledning", c.reason]] }),
  return_approved: caseHandler("return_approved", { items: true, facts: deadline, message: instructionsMessage, after: markInstructionsSent, allowedStatuses: ["approved", "instructions_sent"] }),
  return_instructions: caseHandler("return_instructions", { facts: deadline, message: instructionsMessage, after: markInstructionsSent }),
  return_reminder: caseHandler("return_reminder", { facts: deadline, allowedStatuses: ["approved", "instructions_sent"] }),
  return_received: caseHandler("return_received", { items: true }),
  return_processing: caseHandler("return_processing", { allowedStatuses: ["inspecting", "received"] }),
  refund_approved: caseHandler("refund_approved", {
    facts: (c) => [["Belopp", c.refund_amount !== null && c.refund_amount !== undefined ? formatSek(c.refund_amount) : null]],
    allowedStatuses: ["refund_approved"],
  }),
  complaint_received: caseHandler("complaint_received", { items: true }),
  complaint_info_request: caseHandler("complaint_info_request", {
    message: async (_c, job) => {
      const m = String(job.payload?.message ?? "").trim();
      return m ? m : { skip: "Meddelande saknas" };
    },
  }),
  replacement_approved: caseHandler("replacement_approved", { items: true, allowedStatuses: ["replacement_approved", "replacement_shipped"] }),
  replacement_shipped: caseHandler("replacement_shipped", { items: true, allowedStatuses: ["replacement_shipped", "closed"] }),
  case_closed: caseHandler("case_closed", { allowedStatuses: ["closed"] }),
};
