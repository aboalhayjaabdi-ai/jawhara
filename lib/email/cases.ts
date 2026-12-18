import crypto from "crypto";
import { supabaseService } from "@/lib/supabase/service-client";
import { enqueueEmail } from "@/lib/email/system/outbox";
import { processJobNow } from "@/lib/email/system/worker";
import { notify } from "@/lib/email/system/notifications";
import { normalizeEmail } from "@/lib/email/system/format";
import { displayOrderNumber } from "@/lib/email/system/order-context";

if (typeof window !== "undefined") {
  throw new Error("lib/email/cases.ts must never be imported into client code");
}

export const CASE_STATUSES: Record<string, string> = {
  requested: "Begäran mottagen",
  approved: "Godkänd",
  instructions_sent: "Instruktioner skickade",
  in_transit: "Retur på väg",
  received: "Mottagen",
  inspecting: "Kontrolleras",
  info_requested: "Väntar på kunden",
  refund_approved: "Återbetalning godkänd",
  refunded: "Återbetald",
  partially_refunded: "Delvis återbetald",
  replacement_approved: "Ersättning godkänd",
  replacement_shipped: "Ersättning skickad",
  rejected: "Avslagen",
  closed: "Avslutad",
};

/** Which customer e-mail a status change triggers (if its automation is on). */
const STATUS_EMAIL: Record<string, string> = {
  approved: "return_approved",
  received: "return_received",
  inspecting: "return_processing",
  refund_approved: "refund_approved",
  replacement_approved: "replacement_approved",
  replacement_shipped: "replacement_shipped",
  closed: "case_closed",
};

function reference(kind: string): string {
  const prefix = kind === "complaint" ? "R" : kind === "exchange" ? "B" : "RT";
  return `${prefix}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export async function createSupportCase(input: {
  kind: "return" | "complaint" | "exchange";
  orderId: string | null;
  conversationId?: string | null;
  customerEmail: string;
  customerName?: string | null;
  reason?: string | null;
  items?: Array<{ orderItemId: string; quantity: number }>;
  adminId?: string | null;
  sendConfirmation?: boolean;
}): Promise<{ id: string; reference: string }> {
  const ref = reference(input.kind);
  const { data, error } = await supabaseService
    .from("support_cases")
    .insert({
      kind: input.kind,
      order_id: input.orderId,
      conversation_id: input.conversationId ?? null,
      customer_email: normalizeEmail(input.customerEmail),
      customer_name: input.customerName ?? null,
      reason: input.reason ?? null,
      items: input.items ?? [],
      reference: ref,
      created_by: input.adminId ?? null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Kunde inte skapa ärendet");
  if (input.sendConfirmation !== false) {
    const key = input.kind === "complaint" ? "complaint_received" : "return_requested";
    await enqueueEmail({ automationKey: key, idempotencyKey: `${key}:${data.id}`, orderId: input.orderId, to: input.customerEmail, payload: { caseId: data.id } });
  }
  let orderNo = "";
  if (input.orderId) {
    const { data: o } = await supabaseService.from("orders").select("order_number").eq("id", input.orderId).maybeSingle();
    orderNo = displayOrderNumber(o?.order_number);
  }
  await notify({
    kind: input.kind === "complaint" ? "complaint" : "return_requested",
    title: input.kind === "complaint" ? `Ny reklamation ${orderNo}`.trim() : `Ny returförfrågan ${orderNo}`.trim(),
    body: input.reason ?? null,
    link: input.orderId ? `/admin/orders/${input.orderId}` : "/admin/email/inkorg",
    dedupeKey: `case:${data.id}`,
  });
  return { id: data.id, reference: ref };
}

/**
 * Moves a case to a new status and queues the matching customer e-mail. Decisions (approve,
 * refund, replacement) are only ever made here, by an admin -- never by the AI.
 */
export async function setCaseStatus(
  caseId: string,
  status: string,
  patch: { refundAmount?: number | null; replacementTrackingNumber?: string | null; replacementCarrier?: string | null; returnDeadlineDays?: number; internalNote?: string | null } = {},
  opts: { sendEmail?: boolean; adminId?: string | null } = {}
): Promise<void> {
  if (!CASE_STATUSES[status]) throw new Error("Ogiltig status");
  const { data: c } = await supabaseService.from("support_cases").select("*").eq("id", caseId).maybeSingle();
  if (!c) throw new Error("Ärendet finns inte");
  const now = new Date();
  const update: Record<string, unknown> = { status, updated_at: now.toISOString() };
  if (status === "approved" && !c.return_deadline) update.return_deadline = new Date(now.getTime() + (patch.returnDeadlineDays ?? 14) * 86_400_000).toISOString().slice(0, 10);
  if (status === "received") update.received_at = now.toISOString();
  if (status === "closed" || status === "rejected") update.closed_at = now.toISOString();
  if (patch.refundAmount !== undefined) update.refund_amount = patch.refundAmount;
  if (patch.replacementTrackingNumber !== undefined) update.replacement_tracking_number = patch.replacementTrackingNumber;
  if (patch.replacementCarrier !== undefined) update.replacement_carrier = patch.replacementCarrier;
  if (patch.internalNote !== undefined) update.internal_note = patch.internalNote;
  const { error } = await supabaseService.from("support_cases").update(update).eq("id", caseId);
  if (error) throw new Error(error.message);

  const key = STATUS_EMAIL[status];
  if (key && opts.sendEmail !== false) {
    // Same status twice (e.g. replacement shipped again with a new number) gets a new key.
    const suffix = status === "replacement_shipped" ? `:${patch.replacementTrackingNumber ?? ""}` : "";
    const res = await enqueueEmail({ automationKey: key, idempotencyKey: `${key}:${caseId}${suffix}`, orderId: c.order_id, to: c.customer_email, payload: { caseId }, createdBy: opts.adminId ?? null });
    if (res.id) await processJobNow(res.id);
  }
}

/** Free-text e-mail for a case ("Komplettering"), written by an admin (optionally AI-drafted). */
export async function sendCaseMessage(caseId: string, message: string, adminId: string): Promise<{ jobId: string | null }> {
  const { data: c } = await supabaseService.from("support_cases").select("id, order_id, customer_email, status").eq("id", caseId).maybeSingle();
  if (!c) throw new Error("Ärendet finns inte");
  const res = await enqueueEmail({
    automationKey: "complaint_info_request",
    idempotencyKey: `complaint_info_request:${caseId}:${Date.now()}`,
    orderId: c.order_id,
    to: c.customer_email,
    payload: { caseId, message, manual: true },
    createdBy: adminId,
  });
  await supabaseService.from("support_cases").update({ status: "info_requested", updated_at: new Date().toISOString() }).eq("id", caseId);
  if (res.id) await processJobNow(res.id);
  return { jobId: res.id };
}
