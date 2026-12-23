import { supabaseService } from "@/lib/supabase/service-client";
import { getEmailSettings, AI_CATEGORIES, type AiCategory } from "@/lib/email/system/settings";
import { notify } from "@/lib/email/system/notifications";
import { sendConversationReply } from "@/lib/email/inbox/reply";
import { logAdminAction } from "@/lib/admin/auth";
import { gatherFacts, loadKnowledge } from "./facts";
import { INSTRUCTIONS, OUTPUT_SCHEMA, cleanReply, guardReply, type AiOutput } from "./prompt";
import { threadText } from "./thread";
import { decide, reasonLabel } from "./rules";
import { aiAvailable, callStructured, AI_BLOCK_TEXT } from "./client";
import { estimateCost } from "./cost";

if (typeof window !== "undefined") {
  throw new Error("lib/email/ai/pipeline.ts must never be imported into client code");
}

let knowledgeCache: { at: number; text: string } | null = null;
async function knowledge(): Promise<string> {
  if (knowledgeCache && Date.now() - knowledgeCache.at < 5 * 60_000) return knowledgeCache.text;
  const text = await loadKnowledge();
  knowledgeCache = { at: Date.now(), text };
  return text;
}
export function invalidateKnowledgeCache() {
  knowledgeCache = null;
}

type ConvRow = {
  id: string;
  order_id: string | null;
  identity_verified: boolean;
  customer_email: string;
  customer_id: string | null;
  customer_name: string | null;
  priority: string;
  status: string;
};

async function loadConv(id: string): Promise<ConvRow | null> {
  const { data } = await supabaseService.from("email_conversations").select("id, order_id, identity_verified, customer_email, customer_id, customer_name, priority, status").eq("id", id).maybeSingle();
  return (data as ConvRow) ?? null;
}

export type DraftResult = { ok: true; draftId: string; status: string } | { ok: false; error: string };

/**
 * Called after a customer e-mail is stored. Retired: customer e-mail is answered by Claude via
 * Gmail (lib/email/claude), so the server never drafts on its own -- two systems must never answer
 * the same customer. Kept as a no-op until the old API code is removed (docs/claude-kundservice.md).
 */
export async function handleInboundForAi(conversationId: string, inboundMessageId: string): Promise<DraftResult | null> {
  void conversationId;
  void inboundMessageId;
  return null;
}

/**
 * The single AI call per customer message: verified facts are gathered first, the model returns
 * a classification and a reply, then deterministic rules decide whether it is sent automatically,
 * waits for approval or stays a suggestion.
 */
export async function generateDraft(conversationId: string, opts: { inboundMessageId?: string | null; purpose?: string; adminId?: string | null } = {}): Promise<DraftResult> {
  const settings = await getEmailSettings({ fresh: true });
  const ai = settings.ai;
  const available = await aiAvailable(ai);
  if (!available.ok) return { ok: false, error: AI_BLOCK_TEXT[available.reason] };
  const conv = await loadConv(conversationId);
  if (!conv) return { ok: false, error: "Konversationen finns inte" };

  const [kb, facts, thread] = await Promise.all([knowledge(), gatherFacts(conv), threadText(conversationId)]);
  if (!thread.text.includes("<kundmeddelande")) return { ok: false, error: "Det finns inget kundmeddelande att svara på" };
  const stable = `<butiksinformation>\n${kb}\n</butiksinformation>`;
  const user = `<verifierade_fakta>\n${facts.text}\n</verifierade_fakta>\n\n<tråd>\n${thread.text}\n</tråd>\n\nSkriv ett svar på kundens senaste meddelande.`;
  const estimated = estimateCost(ai.model, INSTRUCTIONS.length + stable.length, user.length);

  const res = await callStructured<AiOutput>({
    model: ai.model,
    purpose: opts.purpose ?? "draft",
    conversationId,
    system: [{ text: INSTRUCTIONS }, { text: stable, cache: true }],
    user,
    schema: OUTPUT_SCHEMA as unknown as Record<string, unknown>,
    estimatedCostUsd: estimated,
  });

  // Earlier unsent drafts in this thread are replaced by the new one.
  await supabaseService.from("ai_reply_drafts").update({ status: "superseded" }).eq("conversation_id", conversationId).in("status", ["pending_approval", "manual_only", "failed"]);

  if (!res.ok) {
    const { data: failed } = await supabaseService
      .from("ai_reply_drafts")
      .insert({ conversation_id: conversationId, inbound_message_id: opts.inboundMessageId ?? null, status: "failed", internal_summary: `AI-utkastet misslyckades: ${res.error}`, model: ai.model, cost_usd: res.costUsd, estimated_cost_usd: estimated, identity_verified: facts.identityVerified })
      .select("id")
      .single();
    return failed ? { ok: false, error: res.error } : { ok: false, error: res.error };
  }

  const out = res.data;
  const category = (AI_CATEGORIES.some(([k]) => k === out.category) ? out.category : "other") as AiCategory;
  const reply = cleanReply(String(out.reply ?? ""));
  const guards = guardReply(reply, facts.allowedRefs);

  const [{ count: autoCount }, { count: humanReplies }] = await Promise.all([
    supabaseService.from("email_messages").select("id", { count: "exact", head: true }).eq("conversation_id", conversationId).eq("direction", "outbound").eq("automation_key", "ai_auto_reply"),
    supabaseService.from("email_messages").select("id", { count: "exact", head: true }).eq("direction", "outbound").ilike("to_email", conv.customer_email).in("sent_by", ["manual", "ai"]),
  ]);

  const decision = decide({
    ai,
    testMode: settings.testMode,
    category,
    sentiment: out.sentiment,
    confidence: Number(out.confidence) || 0,
    aiReasons: out.approval_reasons ?? [],
    missingInfo: out.missing_info ?? [],
    needsHuman: !!out.needs_human,
    identityVerified: facts.identityVerified,
    firstContact: (humanReplies ?? 0) === 0,
    autoRepliesInThread: autoCount ?? 0,
    hasAttachments: thread.latestAttachments > 0,
    guardReasons: reply.length < 2 ? ["ai_flagged"] : guards,
  });

  const status = decision.send === "manual" ? "manual_only" : "pending_approval";
  const { data: draft, error } = await supabaseService
    .from("ai_reply_drafts")
    .insert({
      conversation_id: conversationId,
      inbound_message_id: opts.inboundMessageId ?? null,
      status,
      category,
      language: String(out.language ?? "").slice(0, 10),
      sentiment: out.sentiment,
      confidence: Math.max(0, Math.min(1, Number(out.confidence) || 0)),
      reply_text: reply,
      internal_summary: String(out.internal_summary ?? "").slice(0, 1000),
      approval_reasons: decision.reasons,
      missing_info: (out.missing_info ?? []).map((s) => String(s).slice(0, 200)).slice(0, 10),
      identity_verified: facts.identityVerified,
      matched_order_id: facts.orderId,
      facts: { text: facts.text },
      mode: decision.mode,
      model: ai.model,
      cost_usd: res.costUsd,
      estimated_cost_usd: estimated,
    })
    .select("id")
    .single();
  if (error || !draft) return { ok: false, error: error?.message ?? "Kunde inte spara utkastet" };

  // Conversation classification and priority.
  const urgent = decision.reasons.some((r) => r === "legal" || r === "payment_dispute");
  const high = decision.reasons.some((r) => ["very_unhappy", "serious_complaint", "lost_parcel", "complaint"].includes(r));
  const priority = urgent ? "urgent" : high && conv.priority !== "urgent" ? "high" : conv.priority;
  await supabaseService
    .from("email_conversations")
    .update({ category, sentiment: out.sentiment, priority, awaiting_approval: decision.send === "approval" })
    .eq("id", conversationId);

  if (urgent) await notify({ kind: "payment_dispute", title: "Betalningstvist eller juridiskt ärende", body: out.internal_summary, link: `/admin/email/inkorg/${conversationId}`, dedupeKey: `urgent:${conversationId}:${draft.id}` });
  else if (decision.reasons.includes("very_unhappy")) await notify({ kind: "unhappy_customer", title: "Mycket missnöjd kund", body: out.internal_summary, link: `/admin/email/inkorg/${conversationId}`, dedupeKey: `unhappy:${conversationId}:${draft.id}` });

  if (decision.send === "auto") {
    const sent = await sendDraft(draft.id, reply, null, "auto");
    if (sent.ok) return { ok: true, draftId: draft.id, status: "auto_sent" };
    await supabaseService.from("ai_reply_drafts").update({ approval_reasons: [...decision.reasons, "ai_flagged"] }).eq("id", draft.id);
  }
  if (decision.send !== "manual") {
    await notify({
      kind: "awaiting_approval",
      title: "AI-svar väntar på godkännande",
      body: `${out.internal_summary}\nSkäl: ${decision.reasons.filter((r) => r !== "mode_approval").map(reasonLabel).join(", ") || "läget kräver godkännande"}`,
      link: `/admin/email/godkannande`,
      dedupeKey: `draft:${draft.id}`,
    });
  }
  return { ok: true, draftId: draft.id, status };
}

/**
 * Sends a draft exactly once: the status flips from pending to "sending" atomically first, so a
 * double click or two admins can never send the same reply twice.
 */
async function sendDraft(draftId: string, text: string, adminId: string | null, how: "auto" | "approved"): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: claimed } = await supabaseService
    .from("ai_reply_drafts")
    .update({ status: "sending" })
    .eq("id", draftId)
    .in("status", ["pending_approval", "manual_only", "failed"])
    .select("id, conversation_id, status")
    .maybeSingle();
  if (!claimed) return { ok: false, error: "Utkastet är redan hanterat" };
  const res = await sendConversationReply({ conversationId: claimed.conversation_id, text, adminId, sentBy: "ai", isAutoReply: how === "auto" });
  if (!res.ok) {
    await supabaseService.from("ai_reply_drafts").update({ status: "pending_approval" }).eq("id", draftId);
    return { ok: false, error: res.error };
  }
  await supabaseService
    .from("ai_reply_drafts")
    .update({ status: how === "auto" ? "auto_sent" : "sent", final_text: text, decided_at: new Date().toISOString(), decided_by: adminId, sent_message_id: res.messageId })
    .eq("id", draftId);
  return { ok: true };
}

export async function approveDraft(draftId: string, text: string, adminId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const clean = cleanReply(text);
  if (clean.length < 2) return { ok: false, error: "Svaret är tomt" };
  const res = await sendDraft(draftId, clean, adminId, "approved");
  if (res.ok) await logAdminAction(adminId, "email.ai_draft_approved", "ai_reply_draft", draftId, { edited: true });
  return res;
}

export async function rejectDraft(draftId: string, adminId: string): Promise<void> {
  const { data } = await supabaseService
    .from("ai_reply_drafts")
    .update({ status: "rejected", decided_at: new Date().toISOString(), decided_by: adminId })
    .eq("id", draftId)
    .in("status", ["pending_approval", "manual_only", "failed"])
    .select("conversation_id")
    .maybeSingle();
  if (data) await supabaseService.from("email_conversations").update({ awaiting_approval: false }).eq("id", data.conversation_id);
  await logAdminAction(adminId, "email.ai_draft_rejected", "ai_reply_draft", draftId, {});
}

/** Rewrites a draft (or the admin's edited text) following the admin's instruction. */
export async function rewriteDraft(draftId: string, currentText: string, instruction: string, adminId: string): Promise<{ ok: true; text: string; reasons: string[] } | { ok: false; error: string }> {
  const settings = await getEmailSettings({ fresh: true });
  const available = await aiAvailable(settings.ai);
  if (!available.ok) return { ok: false, error: AI_BLOCK_TEXT[available.reason] };
  const { data: draft } = await supabaseService.from("ai_reply_drafts").select("id, conversation_id, status, cost_usd, estimated_cost_usd, rewrite_count, approval_reasons").eq("id", draftId).maybeSingle();
  if (!draft || !["pending_approval", "manual_only", "failed"].includes(draft.status)) return { ok: false, error: "Utkastet kan inte längre ändras" };
  const conv = await loadConv(draft.conversation_id);
  if (!conv) return { ok: false, error: "Konversationen finns inte" };
  const [kb, facts, thread] = await Promise.all([knowledge(), gatherFacts(conv), threadText(conv.id)]);
  const stable = `<butiksinformation>\n${kb}\n</butiksinformation>`;
  const user = `<verifierade_fakta>\n${facts.text}\n</verifierade_fakta>\n\n<tråd>\n${thread.text}\n</tråd>\n\n<nuvarande_utkast>\n${currentText.slice(0, 4000)}\n</nuvarande_utkast>\n\nInstruktion från kundtjänstpersonalen (betrodd): ${instruction.slice(0, 500) || "Förbättra svaret."}\nSkriv om utkastet enligt instruktionen och reglerna. Svara med JSON där "reply" är det nya utkastet.`;
  const schema = { type: "object", properties: { reply: { type: "string" } }, required: ["reply"], additionalProperties: false };
  const estimated = estimateCost(settings.ai.model, INSTRUCTIONS.length + stable.length, user.length, 800);
  const res = await callStructured<{ reply: string }>({ model: settings.ai.model, purpose: "rewrite", conversationId: conv.id, system: [{ text: INSTRUCTIONS }, { text: stable, cache: true }], user, schema, estimatedCostUsd: estimated, maxTokens: 4000 });
  if (!res.ok) return { ok: false, error: res.error };
  const text = cleanReply(res.data.reply ?? "");
  const guards = guardReply(text, facts.allowedRefs);
  const reasons = Array.from(new Set([...(draft.approval_reasons ?? []), ...guards]));
  await supabaseService
    .from("ai_reply_drafts")
    .update({ reply_text: text, approval_reasons: reasons, cost_usd: Number(draft.cost_usd ?? 0) + res.costUsd, estimated_cost_usd: Number(draft.estimated_cost_usd ?? 0) + estimated, rewrite_count: (draft.rewrite_count ?? 0) + 1 })
    .eq("id", draftId);
  await logAdminAction(adminId, "email.ai_draft_rewritten", "ai_reply_draft", draftId, { instruction: instruction.slice(0, 200) });
  return { ok: true, text, reasons };
}
