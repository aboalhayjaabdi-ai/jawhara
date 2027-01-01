"use server";

import { revalidatePath } from "next/cache";
import { requireFullAdminSession, logAdminAction } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { getEmailSettings, updateEmailSettings, invalidateEmailSettings, AI_MODELS, type AiSettings, type DeliverySettings, type AbandonedCartSettings, type InboundSettings } from "@/lib/email/system/settings";
import { setAutomationState } from "@/lib/email/system/automation-state";
import { getAutomation } from "@/lib/email/system/registry";
import { getTemplateDef, renderTemplate, type TemplateContent } from "@/lib/email/system/catalog";
import { saveTemplateDraft, publishTemplate, resetTemplateDraft, discardTemplateDraft, getStoredTemplate, cleanContent } from "@/lib/email/system/template-store";
import { sampleEmailData } from "@/lib/email/system/samples";
import { deliverEmail } from "@/lib/email/system/deliver";
import { enqueueEmail } from "@/lib/email/system/outbox";
import { processJobNow } from "@/lib/email/system/worker";
import { suppress, unsuppress } from "@/lib/email/system/suppressions";
import { isValidEmail, normalizeEmail } from "@/lib/email/system/format";
import { sendConversationReply } from "@/lib/email/inbox/reply";
import { refreshConversation } from "@/lib/email/inbox/ingest";
import { generateDraft, approveDraft, rejectDraft, rewriteDraft, invalidateKnowledgeCache } from "@/lib/email/ai/pipeline";
import { cleanReply } from "@/lib/email/ai/prompt";
import { createSupportCase, setCaseStatus, sendCaseMessage } from "@/lib/email/cases";

export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: (e as Error)?.message ?? String(e) });

function revalidateEmail(paths: string[] = []) {
  for (const p of ["/admin/email", ...paths]) revalidatePath(p);
}

// ------------------------------------------------------------------ conversations

export async function setConversationStatus(id: string, status: "open" | "pending" | "closed"): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    if (!["open", "pending", "closed"].includes(status)) return { ok: false, error: "Ogiltig status" };
    await supabaseService
      .from("email_conversations")
      .update({ status, closed_at: status === "closed" ? new Date().toISOString() : null, needs_reply: status === "closed" ? false : undefined, updated_at: new Date().toISOString() })
      .eq("id", id);
    await logAdminAction(admin.adminId, "email.conversation_status", "email_conversation", id, { status });
    revalidateEmail([`/admin/email/inkorg/${id}`, "/admin/email/inkorg"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setConversationFlags(ids: string[], flags: { is_read?: boolean; archived?: boolean; priority?: string; needs_reply?: boolean }): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (flags.is_read !== undefined) update.is_read = flags.is_read;
    if (flags.needs_reply !== undefined) update.needs_reply = flags.needs_reply;
    if (flags.archived !== undefined) update.archived_at = flags.archived ? new Date().toISOString() : null;
    if (flags.priority && ["low", "normal", "high", "urgent"].includes(flags.priority)) update.priority = flags.priority;
    const clean = ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i)).slice(0, 200);
    if (!clean.length) return { ok: false, error: "Inget valt" };
    await supabaseService.from("email_conversations").update(update).in("id", clean);
    if (flags.archived !== undefined) await logAdminAction(admin.adminId, flags.archived ? "email.conversation_archived" : "email.conversation_unarchived", "email_conversation", clean[0], { count: clean.length });
    revalidateEmail(["/admin/email/inkorg", ...clean.map((i) => `/admin/email/inkorg/${i}`)]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function addConversationNote(id: string, body: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const text = body.trim().slice(0, 5000);
    if (!text) return { ok: false, error: "Anteckningen är tom" };
    await supabaseService.from("email_conversation_notes").insert({ conversation_id: id, body: text, author_id: admin.adminId });
    revalidatePath(`/admin/email/inkorg/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteConversationNote(noteId: string, conversationId: string): Promise<ActionResult> {
  try {
    await requireFullAdminSession();
    await supabaseService.from("email_conversation_notes").delete().eq("id", noteId);
    revalidatePath(`/admin/email/inkorg/${conversationId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function sendManualReply(conversationId: string, text: string, closeAfter = false): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const res = await sendConversationReply({ conversationId, text, adminId: admin.adminId, sentBy: "manual" });
    if (!res.ok) return { ok: false, error: res.error };
    // A manual answer replaces any AI suggestion waiting in the thread.
    await supabaseService.from("ai_reply_drafts").update({ status: "superseded" }).eq("conversation_id", conversationId).in("status", ["pending_approval", "manual_only", "failed"]);
    if (closeAfter) await supabaseService.from("email_conversations").update({ status: "closed", closed_at: new Date().toISOString() }).eq("id", conversationId);
    await logAdminAction(admin.adminId, "email.reply_sent", "email_conversation", conversationId, {});
    revalidateEmail([`/admin/email/inkorg/${conversationId}`, "/admin/email/inkorg", "/admin/email/godkannande"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function linkConversationOrder(conversationId: string, orderNumber: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const n = orderNumber.replace(/[^0-9]/g, "");
    if (!n) return { ok: false, error: "Ange ett ordernummer" };
    const { data: o } = await supabaseService.from("orders").select("id, email").in("order_number", [n, `#${n}`]).limit(1).maybeSingle();
    if (!o) return { ok: false, error: "Ordern hittades inte" };
    const { data: conv } = await supabaseService.from("email_conversations").select("customer_email").eq("id", conversationId).maybeSingle();
    const verified = !!o.email && !!conv && normalizeEmail(o.email) === normalizeEmail(conv.customer_email);
    // Linking by hand never makes the identity "verified" unless the addresses match.
    await refreshConversation(conversationId, { orderId: o.id, identityVerified: verified });
    await supabaseService.from("email_conversations").update({ order_id: o.id, identity_verified: verified }).eq("id", conversationId);
    await logAdminAction(admin.adminId, "email.conversation_linked_order", "email_conversation", conversationId, { orderId: o.id, verified });
    revalidatePath(`/admin/email/inkorg/${conversationId}`);
    return { ok: true, message: verified ? "Ordern kopplades. Identiteten är verifierad." : "Ordern kopplades. E-postadresserna skiljer sig, så identiteten räknas inte som verifierad." };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ AI drafts

export async function requestAiDraft(conversationId: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const res = await generateDraft(conversationId, { purpose: "manual_request", adminId: admin.adminId });
    revalidateEmail([`/admin/email/inkorg/${conversationId}`, "/admin/email/godkannande"]);
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  } catch (e) {
    return fail(e);
  }
}

export async function approveAiDraft(draftId: string, text: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const { data: d } = await supabaseService.from("ai_reply_drafts").select("id, channel, status, conversation_id").eq("id", draftId).maybeSingle();
    if (d?.channel === "gmail") {
      // Claude's Gmail drafts are sent from Gmail by Claude at its next run, so the customer gets the
      // answer from the same address and in the same Gmail thread as before.
      const clean = cleanReply(text);
      if (clean.length < 2) return { ok: false, error: "Svaret är tomt" };
      const { data: upd } = await supabaseService
        .from("ai_reply_drafts")
        .update({ status: "approved", final_text: clean, decided_by: admin.adminId })
        .eq("id", draftId)
        .in("status", ["pending_approval", "manual_only", "failed"])
        .select("id")
        .maybeSingle();
      if (!upd) return { ok: false, error: "Utkastet är redan hanterat" };
      await supabaseService.from("email_conversations").update({ awaiting_approval: false }).eq("id", d.conversation_id);
      await logAdminAction(admin.adminId, "email.ai_draft_approved", "ai_reply_draft", draftId, { channel: "gmail" });
      revalidateEmail(["/admin/email/godkannande", "/admin/email/inkorg", "/admin/email/claude"]);
      return { ok: true, message: "Godkänt. Claude skickar svaret från Gmail vid nästa körning. Du kan också skicka utkastet direkt i Gmail." };
    }
    const res = await approveDraft(draftId, text, admin.adminId);
    revalidateEmail(["/admin/email/godkannande", "/admin/email/inkorg"]);
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  } catch (e) {
    return fail(e);
  }
}

export async function rejectAiDraft(draftId: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await rejectDraft(draftId, admin.adminId);
    revalidateEmail(["/admin/email/godkannande", "/admin/email/inkorg"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function rewriteAiDraft(draftId: string, currentText: string, instruction: string): Promise<ActionResult<{ text: string }>> {
  try {
    const admin = await requireFullAdminSession();
    const res = await rewriteDraft(draftId, currentText, instruction, admin.adminId);
    return res.ok ? { ok: true, data: { text: res.text } } : { ok: false, error: res.error };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ cases

export async function createCaseAction(input: { kind: "return" | "complaint" | "exchange"; orderId: string | null; conversationId?: string | null; customerEmail: string; customerName?: string | null; reason?: string | null; sendConfirmation: boolean }): Promise<ActionResult<{ reference: string }>> {
  try {
    const admin = await requireFullAdminSession();
    const res = await createSupportCase({ ...input, adminId: admin.adminId });
    await logAdminAction(admin.adminId, "email.case_created", "support_case", res.id, { kind: input.kind });
    if (input.orderId) revalidatePath(`/admin/orders/${input.orderId}`);
    if (input.conversationId) revalidatePath(`/admin/email/inkorg/${input.conversationId}`);
    return { ok: true, data: { reference: res.reference } };
  } catch (e) {
    return fail(e);
  }
}

export async function setCaseStatusAction(caseId: string, status: string, patch: { refundAmount?: number | null; replacementTrackingNumber?: string | null; replacementCarrier?: string | null; internalNote?: string | null }, sendEmail: boolean): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await setCaseStatus(caseId, status, patch, { sendEmail, adminId: admin.adminId });
    await logAdminAction(admin.adminId, "email.case_status", "support_case", caseId, { status, sendEmail });
    revalidateEmail(["/admin/email/inkorg"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function sendCaseMessageAction(caseId: string, message: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    if (message.trim().length < 5) return { ok: false, error: "Meddelandet är för kort" };
    await sendCaseMessage(caseId, message.trim(), admin.adminId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ automations

export async function setAutomationEnabled(key: string, enabled: boolean): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const def = getAutomation(key);
    if (!def) return { ok: false, error: "Okänd automation" };
    if (def.handledBy === "shopify" && enabled) {
      // Turning on Jawhara's version of a mail Shopify already sends would send it twice.
      const { data } = await supabaseService.from("email_automation_settings").select("config").eq("key", key).maybeSingle();
      if (!(data?.config as any)?.shopifyDisabledConfirmed) return { ok: false, error: "Shopify skickar redan det här mejlet. Stäng av det i Shopify och bekräfta det på automationens sida först." };
    }
    if (def.isMarketing && enabled) {
      const settings = await getEmailSettings({ fresh: true });
      if (!settings.marketingEnabled) return { ok: false, error: "Marknadsföring är avstängd i inställningarna. Aktivera den först." };
    }
    await setAutomationState(key, { enabled }, admin.adminId);
    // The review request already has its own switch (Recensioner); keep both in step so there is
    // one truth, not two parallel settings.
    if (key === "review_request") {
      await supabaseService.from("store_settings").update({ value: enabled, updated_at: new Date().toISOString() }).eq("key", "review_request_emails_enabled");
      revalidatePath("/admin/reviews");
    }
    await logAdminAction(admin.adminId, enabled ? "email.automation_enabled" : "email.automation_disabled", "email_automation", key, {});
    revalidateEmail(["/admin/email/automatiseringar", `/admin/email/automatiseringar/${key}`]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function updateAutomation(key: string, input: { delayMinutes?: number | null; config?: Record<string, unknown> }): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const def = getAutomation(key);
    if (!def) return { ok: false, error: "Okänd automation" };
    const config: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input.config ?? {})) {
      if (typeof v === "string") config[k] = v.trim().slice(0, 2000);
      else if (typeof v === "boolean" || typeof v === "number") config[k] = v;
    }
    await setAutomationState(key, { delayMinutes: input.delayMinutes, config }, admin.adminId);
    await logAdminAction(admin.adminId, "email.automation_updated", "email_automation", key, { delayMinutes: input.delayMinutes, configKeys: Object.keys(config) });
    revalidateEmail(["/admin/email/automatiseringar", `/admin/email/automatiseringar/${key}`]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ templates

export async function saveTemplate(key: string, content: Partial<TemplateContent>): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const def = getTemplateDef(key);
    if (!def) return { ok: false, error: "Okänd mall" };
    const clean = cleanContent(content, def);
    const probe = renderTemplate(def, clean, await sampleEmailData(def));
    if (probe.error) return { ok: false, error: `Mallen kan inte sparas: ${probe.error}` };
    await saveTemplateDraft(key, clean, admin.adminId);
    revalidatePath(`/admin/email/mallar/${key}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function publishTemplateAction(key: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await publishTemplate(key, admin.adminId);
    await logAdminAction(admin.adminId, "email_templates.publish", "email_template", key, {});
    revalidateEmail(["/admin/email/mallar", `/admin/email/mallar/${key}`]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function resetTemplateAction(key: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await resetTemplateDraft(key, admin.adminId);
    await logAdminAction(admin.adminId, "email_templates.reset_draft", "email_template", key, {});
    revalidatePath(`/admin/email/mallar/${key}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function discardTemplateAction(key: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await discardTemplateDraft(key, admin.adminId);
    revalidatePath(`/admin/email/mallar/${key}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Test e-mail: sample data, the draft (or live) content, "[TEST]" in the subject, and only ever to
 * one of the approved test addresses in the settings -- never a customer.
 */
export async function sendTemplateTest(key: string, to: string, version: "draft" | "live" = "draft"): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const settings = await getEmailSettings({ fresh: true });
    const recipient = normalizeEmail(to);
    if (!settings.testRecipients.map(normalizeEmail).includes(recipient)) return { ok: false, error: "Testmejl skickas bara till godkända testadresser (Inställningar → Testläge)." };
    const def = getTemplateDef(key);
    const stored = await getStoredTemplate(key);
    if (!def || !stored) return { ok: false, error: "Okänd mall" };
    const r = renderTemplate(def, version === "draft" ? stored.draft : stored.live, await sampleEmailData(def), { testBanner: "Testmejl med exempeldata. Inte skickat till någon kund." });
    if (r.error) return { ok: false, error: r.error };
    const res = await deliverEmail({
      to: recipient,
      subject: `[TEST] ${r.subject}`,
      html: r.html,
      text: r.text,
      kind: def.footer === "marketing" ? "marketing" : def.footer === "support" ? "support" : "transactional",
      meta: { sentBy: "test", isTest: true, templateKey: key, adminId: admin.adminId },
    });
    if (!res.ok) return { ok: false, error: res.error };
    await logAdminAction(admin.adminId, "email_templates.send_test", "email_template", key, { to: recipient, version });
    return { ok: true, message: `Testmejl skickat till ${recipient}` };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ order page / manual sends

/** Sends one template for an order now (manual send). Runs through the normal queue and checks. */
export async function sendOrderTemplate(orderId: string, automationKey: string, message?: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const def = getAutomation(automationKey);
    if (!def || !def.templateKey || def.isMarketing) return { ok: false, error: "Mallen kan inte skickas manuellt härifrån" };
    const { data: order } = await supabaseService.from("orders").select("id, email").eq("id", orderId).maybeSingle();
    if (!order?.email) return { ok: false, error: "Ordern saknar e-postadress" };
    const res = await enqueueEmail({
      automationKey,
      idempotencyKey: `manual:${automationKey}:${orderId}:${Date.now()}`,
      orderId,
      to: order.email,
      payload: { manual: true, message: message?.trim().slice(0, 4000) || undefined },
      createdBy: admin.adminId,
    });
    if (!res.id) return { ok: false, error: res.error ?? "Kunde inte lägga mejlet i kön" };
    const run = await processJobNow(res.id);
    const { data: job } = await supabaseService.from("email_jobs").select("status, skip_reason, last_error").eq("id", res.id).maybeSingle();
    await logAdminAction(admin.adminId, "email.manual_template_sent", "order", orderId, { automationKey, status: job?.status });
    revalidatePath(`/admin/orders/${orderId}`);
    if (job?.status === "sent") return { ok: true, message: "Mejlet skickades" };
    if (job?.status === "skipped") return { ok: false, error: `Skickades inte: ${job.skip_reason ?? "villkoren uppfylls inte"}` };
    if (run.paused) return { ok: true, message: "Utskick är pausade. Mejlet ligger i kön." };
    return { ok: false, error: job?.last_error ?? `Status: ${job?.status ?? "okänd"}` };
  } catch (e) {
    return fail(e);
  }
}

/** Starts (or reuses) a conversation with the order's customer and sends a free-text message. */
export async function sendOrderMessage(orderId: string, subject: string, text: string): Promise<ActionResult<{ conversationId: string }>> {
  try {
    const admin = await requireFullAdminSession();
    const { data: order } = await supabaseService.from("orders").select("id, email, order_number, customer_id").eq("id", orderId).maybeSingle();
    if (!order?.email || !isValidEmail(order.email)) return { ok: false, error: "Ordern saknar giltig e-postadress" };
    const email = normalizeEmail(order.email);
    const { data: existing } = await supabaseService.from("email_conversations").select("id").eq("order_id", orderId).ilike("customer_email", email).order("last_message_at", { ascending: false }).limit(1).maybeSingle();
    let conversationId = existing?.id as string | undefined;
    if (!conversationId) {
      const { data: conv, error } = await supabaseService
        .from("email_conversations")
        .insert({ customer_email: email, customer_id: order.customer_id, order_id: orderId, identity_verified: true, subject: subject.trim().slice(0, 300) || `Din beställning #${String(order.order_number).replace(/^#/, "")}`, source: "outbound", status: "pending", is_read: true, needs_reply: false, search_text: "" })
        .select("id")
        .single();
      if (error || !conv) return { ok: false, error: error?.message ?? "Kunde inte skapa konversationen" };
      conversationId = conv.id as string;
    }
    const res = await sendConversationReply({ conversationId, text, adminId: admin.adminId, sentBy: "manual" });
    if (!res.ok) return { ok: false, error: res.error };
    await logAdminAction(admin.adminId, "email.order_message_sent", "order", orderId, { conversationId });
    revalidatePath(`/admin/orders/${orderId}`);
    return { ok: true, data: { conversationId } };
  } catch (e) {
    return fail(e);
  }
}

/** Sends an earlier e-mail again, as a new message. The original stays in the history unchanged. */
export async function resendMessage(messageId: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const { data: m } = await supabaseService.from("email_messages").select("*").eq("id", messageId).maybeSingle();
    if (!m || m.direction !== "outbound") return { ok: false, error: "Bara skickade mejl kan skickas om" };
    if (m.is_test || m.status === "test_blocked") return { ok: false, error: "Testmejl skickas inte om" };
    if (!m.html) return { ok: false, error: "Mejlets innehåll finns inte sparat" };
    const res = await deliverEmail({
      to: m.to_email,
      subject: m.subject,
      html: m.html,
      text: m.text_body,
      kind: m.is_marketing ? "marketing" : m.template_key === "support_reply" ? "support" : "transactional",
      meta: { sentBy: "manual", adminId: admin.adminId, orderId: m.order_id, customerId: m.customer_id, conversationId: m.conversation_id, templateKey: m.template_key, automationKey: null, isMarketing: m.is_marketing },
    });
    if (!res.ok) return { ok: false, error: res.error };
    await logAdminAction(admin.adminId, "email.message_resent", "email_message", messageId, { newMessageId: res.messageId });
    revalidateEmail(["/admin/email/historik", `/admin/email/historik/${messageId}`, ...(m.order_id ? [`/admin/orders/${m.order_id}`] : [])]);
    return { ok: true, message: "Mejlet skickades igen" };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelJob(jobId: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await supabaseService.from("email_jobs").update({ status: "cancelled", skip_reason: "Avbrutet manuellt", updated_at: new Date().toISOString() }).eq("id", jobId).in("status", ["pending"]);
    await logAdminAction(admin.adminId, "email.job_cancelled", "email_job", jobId, {});
    revalidateEmail();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function retryJob(jobId: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await supabaseService.from("email_jobs").update({ status: "pending", attempts: 0, last_error: null, send_after: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", jobId).eq("status", "failed");
    await processJobNow(jobId);
    await logAdminAction(admin.adminId, "email.job_retried", "email_job", jobId, {});
    revalidateEmail();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ settings

export type GeneralSettingsInput = {
  senderName: string;
  senderAddress: string;
  replyTo: string;
  marketingSenderAddress: string;
  testRecipients: string[];
};

const OWN_DOMAIN = /@jawhara\.se$/i;

export async function saveGeneralSettings(input: GeneralSettingsInput): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const addrs = [input.senderAddress, input.replyTo, input.marketingSenderAddress].map(normalizeEmail);
    if (!addrs.every((a) => isValidEmail(a) && OWN_DOMAIN.test(a))) return { ok: false, error: "Avsändar- och svarsadresser måste vara giltiga adresser på jawhara.se (domänen som är verifierad för utskick)." };
    if (/no-?reply/i.test(input.replyTo)) return { ok: false, error: "Svarsadressen får inte vara en no-reply-adress: kunder måste kunna svara." };
    const tests = [...new Set(input.testRecipients.map(normalizeEmail).filter(Boolean))];
    if (!tests.length || !tests.every(isValidEmail)) return { ok: false, error: "Ange minst en giltig testadress." };
    const name = input.senderName.replace(/[<>"\r\n]/g, "").trim().slice(0, 60);
    if (!name) return { ok: false, error: "Avsändarnamn krävs" };
    await updateEmailSettings({ sender_name: name, sender_address: addrs[0], reply_to: addrs[1], marketing_sender_address: addrs[2], test_recipients: tests.slice(0, 10) }, admin.adminId);
    await logAdminAction(admin.adminId, "email.settings_general", "email_settings", "1", {});
    revalidateEmail(["/admin/email/installningar"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setSwitches(input: { test_mode?: boolean; divert_to_test?: boolean; automations_paused?: boolean; marketing_enabled?: boolean }): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const patch: Record<string, boolean> = {};
    for (const k of ["test_mode", "divert_to_test", "automations_paused", "marketing_enabled"] as const) if (typeof input[k] === "boolean") patch[k] = input[k]!;
    await updateEmailSettings(patch, admin.adminId);
    await logAdminAction(admin.adminId, "email.settings_switches", "email_settings", "1", patch);
    revalidateEmail(["/admin/email/installningar"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Pauses or resumes Claude's customer service. Order and delivery e-mails are not affected. */
export async function setClaudePaused(paused: boolean): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const current = (await getEmailSettings({ fresh: true })).ai;
    await updateEmailSettings({ ai: { ...current, paused: paused === true } }, admin.adminId);
    await logAdminAction(admin.adminId, "email.claude_paused", "email_settings", "1", { paused: paused === true });
    revalidateEmail(["/admin/email/claude", "/admin/email/installningar"]);
    return { ok: true, message: paused ? "Claude är pausad. Order- och leveransmejl fortsätter som vanligt." : "Claude är igång igen från nästa körning." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveAiSettings(ai: AiSettings): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    if (!["auto", "approval", "manual"].includes(ai.mode)) return { ok: false, error: "Ogiltigt läge" };
    const current = (await getEmailSettings({ fresh: true })).ai;
    const gmailAddress = normalizeEmail(String(ai.gmailAddress ?? ""));
    if (gmailAddress && !isValidEmail(gmailAddress)) return { ok: false, error: "Ogiltig Gmail-adress" };
    const clean: AiSettings = {
      ...current,
      ...ai,
      // The model belonged to the old server AI; Claude via Gmail uses the owner's own Claude.
      model: AI_MODELS.some((m) => m.id === ai.model) ? ai.model : current.model,
      gmailAddress,
      scheduleNote: String(ai.scheduleNote ?? "").trim().slice(0, 80),
      holdRules: Object.fromEntries(Object.entries({ ...current.holdRules, ...(ai.holdRules ?? {}) }).map(([k, v]) => [k, v === true])) as AiSettings["holdRules"],
      dailyBudgetUsd: Math.max(0, Math.min(1000, Number(ai.dailyBudgetUsd) || 0)),
      monthlyBudgetUsd: Math.max(0, Math.min(10000, Number(ai.monthlyBudgetUsd) || 0)),
      minConfidenceForAuto: Math.max(0, Math.min(1, Number(ai.minConfidenceForAuto) || 0)),
      maxAutoRepliesPerThread: Math.max(0, Math.min(50, Math.round(Number(ai.maxAutoRepliesPerThread) || 0))),
    };
    await updateEmailSettings({ ai: clean }, admin.adminId);
    await logAdminAction(admin.adminId, "email.settings_ai", "email_settings", "1", { mode: clean.mode, paused: clean.paused, enabled: clean.enabled });
    revalidateEmail(["/admin/email/installningar", "/admin/email/claude"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveSection(section: "delivery" | "abandoned_cart" | "inbound" | "notifications", value: DeliverySettings | AbandonedCartSettings | InboundSettings | Record<string, boolean>): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await updateEmailSettings({ [section]: value } as any, admin.adminId);
    invalidateEmailSettings();
    await logAdminAction(admin.adminId, `email.settings_${section}`, "email_settings", "1", {});
    revalidateEmail(["/admin/email/installningar"]);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function addSuppression(email: string, scope: "marketing" | "all", reason: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const e = normalizeEmail(email);
    if (!isValidEmail(e)) return { ok: false, error: "Ogiltig e-postadress" };
    await suppress(e, scope, reason.trim().slice(0, 200) || "Spärrad manuellt", "admin");
    await logAdminAction(admin.adminId, "email.suppression_added", "email_suppression", e, { scope });
    revalidatePath("/admin/email/installningar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeSuppression(email: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await unsuppress(normalizeEmail(email));
    await logAdminAction(admin.adminId, "email.suppression_removed", "email_suppression", normalizeEmail(email), {});
    revalidatePath("/admin/email/installningar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveKnowledgeEntry(input: { id?: string | null; kind: string; title: string; content: string; active: boolean; position?: number }): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const row = { kind: input.kind.trim().slice(0, 40) || "fakta", title: input.title.trim().slice(0, 200), content: input.content.trim().slice(0, 8000), active: input.active, position: input.position ?? 0, updated_at: new Date().toISOString(), updated_by: admin.adminId };
    if (!row.title || !row.content) return { ok: false, error: "Rubrik och text krävs" };
    if (input.id) await supabaseService.from("knowledge_base_entries").update(row).eq("id", input.id);
    else await supabaseService.from("knowledge_base_entries").insert(row);
    invalidateKnowledgeCache();
    await logAdminAction(admin.adminId, "email.knowledge_saved", "knowledge_base_entry", input.id ?? "new", { title: row.title });
    revalidatePath("/admin/email/installningar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteKnowledgeEntry(id: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    await supabaseService.from("knowledge_base_entries").delete().eq("id", id);
    invalidateKnowledgeCache();
    await logAdminAction(admin.adminId, "email.knowledge_deleted", "knowledge_base_entry", id, {});
    revalidatePath("/admin/email/installningar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function markNotificationsRead(ids?: string[]): Promise<ActionResult> {
  try {
    await requireFullAdminSession();
    let q = supabaseService.from("email_notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
    if (ids?.length) q = q.in("id", ids);
    await q;
    revalidateEmail();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ delivery times

export async function saveDeliveryRule(input: {
  id?: string | null;
  scope: "default" | "collection" | "product";
  targetId?: string | null;
  handlingMin: number;
  handlingMax: number;
  transitMin: number;
  transitMax: number;
  note?: string | null;
}): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const n = (v: unknown) => Math.round(Number(v));
    const [hMin, hMax, tMin, tMax] = [n(input.handlingMin), n(input.handlingMax), n(input.transitMin), n(input.transitMax)];
    if ([hMin, hMax, tMin, tMax].some((v) => !Number.isFinite(v) || v < 0 || v > 120)) return { ok: false, error: "Dagarna måste vara heltal mellan 0 och 120" };
    if (hMax < hMin || tMax < tMin) return { ok: false, error: "Högsta antal dagar kan inte vara lägre än lägsta" };
    if (!["default", "collection", "product"].includes(input.scope)) return { ok: false, error: "Ogiltig typ" };
    if (input.scope !== "default" && !input.targetId) return { ok: false, error: input.scope === "collection" ? "Välj en kollektion" : "Välj en produkt" };
    const row = {
      scope: input.scope,
      collection_id: input.scope === "collection" ? input.targetId : null,
      product_id: input.scope === "product" ? input.targetId : null,
      handling_min: hMin,
      handling_max: hMax,
      transit_min: tMin,
      transit_max: tMax,
      note: (input.note ?? "").trim().slice(0, 300) || null,
      updated_at: new Date().toISOString(),
      updated_by: admin.adminId,
    };
    const { error } = input.id ? await supabaseService.from("delivery_time_rules").update(row).eq("id", input.id) : await supabaseService.from("delivery_time_rules").insert(row);
    if (error) return { ok: false, error: error.code === "23505" ? "Det finns redan en leveranstid för den här kollektionen eller produkten" : error.message };
    await logAdminAction(admin.adminId, "email.delivery_time_saved", "delivery_time_rule", input.id ?? "new", { scope: row.scope, hMin, hMax, tMin, tMax });
    revalidatePath("/admin/email/installningar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteDeliveryRule(id: string): Promise<ActionResult> {
  try {
    const admin = await requireFullAdminSession();
    const { data } = await supabaseService.from("delivery_time_rules").select("scope").eq("id", id).maybeSingle();
    if (data?.scope === "default") return { ok: false, error: "Standardleveranstiden kan inte tas bort, bara ändras" };
    await supabaseService.from("delivery_time_rules").delete().eq("id", id);
    await logAdminAction(admin.adminId, "email.delivery_time_deleted", "delivery_time_rule", id, {});
    revalidatePath("/admin/email/installningar");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
