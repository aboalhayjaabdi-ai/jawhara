import { supabaseService } from "@/lib/supabase/service-client";
import { storeForNode } from "@/lib/shopify/client";
import { syncSingleShopifyOrder } from "@/lib/shopify/order-sync-shared";
import { getEmailSettings, AI_CATEGORIES, type AiCategory, type EmailSettings } from "@/lib/email/system/settings";
import { notify } from "@/lib/email/system/notifications";
import { ingestInbound, refreshConversation, stripQuoted } from "@/lib/email/inbox/ingest";
import { matchConversationOrder } from "@/lib/email/inbox/order-match";
import { orderEstimateLines } from "@/lib/tracking/delivery-estimate";
import { replySubject } from "@/lib/email/inbox/reply";
import { htmlToText, normalizeEmail, normalizeSearch, isValidEmail } from "@/lib/email/system/format";
import { siteUrl } from "@/lib/email/system/design";
import { displayOrderNumber, loadOrderContext } from "@/lib/email/system/order-context";
import { describeOrder, gatherFacts, loadKnowledge } from "@/lib/email/ai/facts";
import { cleanReply, guardReply } from "@/lib/email/ai/prompt";
import { isKlarnaReply, isOldOrderReturn, OLD_ORDER_MARK, offersPartialRefund } from "@/lib/email/ai/old-orders";
import { reasonLabel } from "@/lib/email/ai/rules";
import { threadText } from "@/lib/email/ai/thread";
import { decideGmail, negativeTone, offTopicDelivery, GMAIL_SYSTEM_REASONS, type GmailDecisionInput } from "./policy";
import { agentInstructions, LOOKBACK_DAYS } from "./instructions";
import { pollShipments } from "@/lib/email/automations/tracking-poll";
import { deliveryTimeLines, deliveryTimesFor, describeDeliveryTime } from "@/lib/email/system/delivery-times";

if (typeof window !== "undefined") {
  throw new Error("lib/email/claude/agent.ts must never be imported into client code");
}

/**
 * Claude via Gmail. Claude (the owner's Claude Pro, a scheduled task with the Gmail connector) reads
 * and answers mail in Gmail; this module is the Jawhara side it talks to through /api/mcp:
 *
 *  - runs: one row per scheduled run, with a heartbeat; a run that never finished is marked
 *    "abandoned" by the next one (interrupted, or the Pro usage limit was reached);
 *  - thread claims: a 30-minute lease per Gmail thread so overlapping runs never answer twice;
 *  - mirror: every customer message and every reply (Claude's or the owner's own from Gmail) is
 *    stored in the admin inbox, keyed by Gmail message id ("gmail:<id>" in provider_id);
 *  - decisions: decideGmail() says send / draft / revise / skip. Nothing is marked as answered
 *    until Claude confirms the Gmail message id of the reply it sent.
 *
 * Every input comes from Claude, which read it in customer e-mail: it is validated and treated as data.
 */

export class ToolError extends Error {}

const STALE_RUN_MINUTES = 20;
const CLAIM_MINUTES = 30;
const MODEL_LABEL = "Claude Pro (Gmail)";
const AUTOMATED_SENDER = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?|noreply-[^@]*)@/i;
const URGENT_RULES = new Set(["legal", "payment_dispute"]);

export type GmailMessageInput = {
  id: string;
  from: string;
  from_name?: string | null;
  reply_to?: string | null;
  to?: string[] | null;
  cc?: string[] | null;
  date?: string | null;
  subject?: string | null;
  text?: string | null;
  from_us?: boolean | null;
  message_id_header?: string | null;
  in_reply_to?: string | null;
  attachments?: Array<{ filename?: string | null; content_type?: string | null }> | null;
};

// ------------------------------------------------------------------ helpers

function str(v: unknown, max = 500): string {
  return typeof v === "string" ? v.slice(0, max) : v == null ? "" : String(v).slice(0, max);
}

/** "Sara Ek <sara@example.com>" -> "sara@example.com" */
export function parseAddress(raw: unknown): string {
  const s = str(raw, 320).trim();
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/);
  return normalizeEmail((m ? m[1] : s).replace(/^mailto:/i, ""));
}

function gmailId(id: unknown): string {
  const s = str(id, 200).trim();
  if (!/^[A-Za-z0-9_\-:.]{4,200}$/.test(s)) throw new ToolError(`Ogiltigt Gmail-id: ${s.slice(0, 40)}`);
  return s;
}

function iso(date: unknown): string | null {
  const t = Date.parse(str(date, 100));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function ownAddresses(settings: EmailSettings): string[] {
  return Array.from(new Set([settings.ai.gmailAddress, settings.senderAddress, settings.replyTo, settings.marketingSenderAddress, "kontakt@jawhara.se"].map((a) => (a ?? "").trim().toLowerCase()).filter(Boolean)));
}

/** The contact form mails support@ from this address: that is a customer writing, not us. */
const CONTACT_FORM_SENDER = "kontakt@jawhara.se";
const CONTACT_FORM_WINDOW_MS = 10 * 60_000;
export type ContactSubmission = { name: string | null; email: string; body: string; created_at: string };

/**
 * The stored form submission behind a contact-form notification: the one closest in time, at most
 * ten minutes away. The address comes from our own table, never from the e-mail's text; when the
 * text is known it must also contain that address.
 */
export function matchSubmission(subs: ContactSubmission[], dateMs: number, text?: string): ContactSubmission | null {
  if (!dateMs) return null;
  const near = subs
    .map((s) => ({ s, diff: Math.abs(Date.parse(s.created_at) - dateMs) }))
    .filter(({ s, diff }) => diff <= CONTACT_FORM_WINDOW_MS && (text === undefined || text.toLowerCase().includes(s.email.toLowerCase())))
    .sort((a, b) => a.diff - b.diff);
  return near[0]?.s ?? null;
}

async function loadSubmissions(dates: number[]): Promise<ContactSubmission[]> {
  const known = dates.filter(Boolean);
  if (!known.length) return [];
  const { data } = await supabaseService
    .from("contact_submissions")
    .select("name, email, body, created_at")
    .gte("created_at", new Date(Math.min(...known) - CONTACT_FORM_WINDOW_MS).toISOString())
    .lte("created_at", new Date(Math.max(...known) + CONTACT_FORM_WINDOW_MS).toISOString())
    .limit(500);
  return (data ?? []) as ContactSubmission[];
}

/** Rewrites contact-form notifications as the customer's own message. */
async function unwrapContactForm(messages: GmailMessageInput[]): Promise<GmailMessageInput[]> {
  const isForm = (m: GmailMessageInput) => parseAddress(m.from) === CONTACT_FORM_SENDER;
  const forms = messages.filter(isForm);
  if (!forms.length) return messages;
  const ms = (m: GmailMessageInput) => Date.parse(str(m.date, 100)) || 0;
  const subs = await loadSubmissions(forms.map(ms));
  return Promise.all(messages.map(async (m) => {
    const sub = isForm(m) ? matchSubmission(subs, ms(m), str(m.text, 100_000)) : null;
    if (!sub) return m;
    const email = normalizeEmail(sub.email);
    // The form already filed this message in the inbox: give that row the Gmail id, so it is not stored twice.
    const at = Date.parse(sub.created_at);
    const { data: filed } = await supabaseService
      .from("email_messages")
      .select("id")
      .eq("direction", "inbound")
      .ilike("from_email", email)
      .is("provider_id", null)
      .gte("created_at", new Date(at - CONTACT_FORM_WINDOW_MS).toISOString())
      .lte("created_at", new Date(at + CONTACT_FORM_WINDOW_MS).toISOString())
      .order("created_at")
      .limit(1);
    if (filed?.[0]) await supabaseService.from("email_messages").update({ provider_id: `gmail:${gmailId(m.id)}` }).eq("id", filed[0].id);
    return { ...m, from: email, from_name: sub.name, reply_to: undefined, text: sub.body, from_us: false };
  }));
}

function isFromUs(m: GmailMessageInput, own: string[]): boolean {
  return m.from_us === true || own.includes(parseAddress(m.from));
}

export function isAutomatedSender(address: string, ignore: string[]): boolean {
  const a = address.toLowerCase();
  if (AUTOMATED_SENDER.test(a)) return true;
  return ignore.map((s) => s.toLowerCase()).filter(Boolean).some((s) => (s.includes("@") ? a === s || (s.endsWith("@") && a.startsWith(s)) : a.endsWith(`@${s}`) || a.startsWith(`${s}@`)));
}

/** Loose text match: is this Gmail message the reply we drafted? (Gmail may re-wrap lines.) */
export function sameReply(sent: string, draft: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const a = norm(sent);
  const b = norm(draft).slice(0, 120);
  return b.length >= 10 && a.includes(b);
}

type RunRow = { id: string; status: string; replied: number; drafted: number; skipped: number; failed: number; threads_checked: number; errors: unknown[] };

async function touchRun(runId: unknown): Promise<RunRow> {
  const id = str(runId, 64);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ToolError("Ogiltigt run_id. Anropa start_run först.");
  const { data } = await supabaseService.from("claude_runs").select("id, status, replied, drafted, skipped, failed, threads_checked, errors").eq("id", id).maybeSingle();
  if (!data) throw new ToolError("Körningen finns inte. Anropa start_run.");
  if (data.status !== "running") throw new ToolError(`Körningen är avslutad (${data.status}). Avsluta.`);
  await supabaseService.from("claude_runs").update({ heartbeat_at: new Date().toISOString() }).eq("id", id);
  return data as RunRow;
}

async function bump(runId: string, field: "replied" | "drafted" | "skipped" | "failed" | "threads_checked", by = 1, error?: string) {
  const { data } = await supabaseService.from("claude_runs").select(`${field}, errors`).eq("id", runId).maybeSingle();
  if (!data) return;
  const patch: Record<string, unknown> = { [field]: Number((data as any)[field] ?? 0) + by };
  if (error) patch.errors = [...(((data as any).errors as unknown[]) ?? []), { at: new Date().toISOString(), error: error.slice(0, 500) }].slice(-50);
  await supabaseService.from("claude_runs").update(patch).eq("id", runId);
}

type ConvRow = { id: string; order_id: string | null; identity_verified: boolean; customer_email: string; customer_id: string | null; customer_name: string | null; priority: string; status: string; subject: string; gmail_thread_id: string | null; last_outbound_at: string | null; auto_handled: boolean };

async function loadConv(id: string): Promise<ConvRow | null> {
  const { data } = await supabaseService
    .from("email_conversations")
    .select("id, order_id, identity_verified, customer_email, customer_id, customer_name, priority, status, subject, gmail_thread_id, last_outbound_at, auto_handled")
    .eq("id", id)
    .maybeSingle();
  return (data as ConvRow) ?? null;
}

async function convForThread(threadId: string): Promise<ConvRow | null> {
  const { data } = await supabaseService.from("email_conversations").select("id").eq("gmail_thread_id", threadId).maybeSingle();
  return data ? loadConv(data.id) : null;
}

async function heldClaim(runId: string, threadId: string) {
  const { data } = await supabaseService.from("claude_thread_claims").select("*").eq("gmail_thread_id", threadId).eq("run_id", runId).eq("skipped", false).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (!data) throw new ToolError("Tråden är inte reserverad för den här körningen. Anropa prepare_thread först.");
  return data as { gmail_thread_id: string; run_id: string; gmail_message_id: string; conversation_id: string | null; draft_id: string | null };
}

async function releaseClaim(threadId: string, runId: string) {
  await supabaseService.from("claude_thread_claims").delete().eq("gmail_thread_id", threadId).eq("run_id", runId).eq("skipped", false);
}

// ------------------------------------------------------------------ start / finish

export async function startRun() {
  const settings = await getEmailSettings({ fresh: true });
  const now = new Date();
  const stale = new Date(now.getTime() - STALE_RUN_MINUTES * 60_000).toISOString();
  const { data: abandoned } = await supabaseService
    .from("claude_runs")
    .update({ status: "abandoned", finished_at: now.toISOString(), stop_reason: "Körningen avslutades inte: den avbröts eller nådde Claudes användningsgräns." })
    .eq("status", "running")
    .lt("heartbeat_at", stale)
    .select("id");
  if (abandoned?.length) {
    // Replies those runs had started but never confirmed go back in the queue (the Gmail thread
    // decides at the next run whether one was in fact sent), and their thread leases are freed.
    const ids = abandoned.map((r) => r.id);
    await supabaseService.from("ai_reply_drafts").update({ status: "failed", internal_summary: "Körningen avbröts innan svaret bekräftades som skickat." }).in("run_id", ids).eq("status", "sending");
    await supabaseService.from("claude_thread_claims").delete().in("run_id", ids).eq("skipped", false);
    await notify({ kind: "claude_problem", title: "En Claude-körning avslutades inte", body: "Körningen avbröts eller nådde användningsgränsen i Claude Pro. Obesvarade mejl tas vid nästa körning.", link: "/admin/email/claude", dedupeKey: `claude_abandoned:${abandoned[0].id}` });
  }

  const stop = async (status: string, reason: string) => {
    await supabaseService.from("claude_runs").insert({ status, finished_at: now.toISOString(), stop_reason: reason });
    return { proceed: false as const, message: `${reason} Avsluta körningen nu utan att göra något mer.` };
  };
  if (!settings.ai.enabled) return stop("paused", "Claude-kundservicen är avstängd i adminpanelen.");
  if (settings.ai.paused) return stop("paused", "Claude-kundservicen är pausad i adminpanelen.");
  const { data: active } = await supabaseService.from("claude_runs").select("id").eq("status", "running").limit(1);
  if (active?.length) return stop("locked", "En annan körning pågår redan.");

  const { data: run, error } = await supabaseService.from("claude_runs").insert({ status: "running" }).select("id").single();
  if (error || !run) throw new ToolError(`Kunde inte starta körningen: ${error?.message ?? "okänt fel"}`);

  const [{ data: approved }, knowledge] = await Promise.all([
    supabaseService.from("ai_reply_drafts").select("id, gmail_thread_id, conversation_id").eq("channel", "gmail").eq("status", "approved").order("created_at").limit(20),
    loadKnowledge(),
  ]);
  const own = ownAddresses(settings);
  return {
    proceed: true as const,
    run_id: run.id as string,
    gmail_address: settings.ai.gmailAddress || null,
    own_addresses: own,
    test_mode: settings.testMode,
    test_recipients: settings.testMode ? settings.testRecipients : [],
    instructions: agentInstructions({ gmailAddress: settings.ai.gmailAddress, ownAddresses: own, testMode: settings.testMode, testRecipients: settings.testRecipients }),
    store_information: knowledge,
    approved_to_send: (approved ?? []).map((d) => ({ draft_id: d.id, gmail_thread_id: d.gmail_thread_id })),
  };
}

export async function finishRun(runIdRaw: unknown, input: { unanswered_remaining?: unknown; stop_reason?: unknown; notes?: unknown }) {
  const run = await touchRun(runIdRaw);
  const remaining = Number.isFinite(Number(input.unanswered_remaining)) ? Math.max(0, Math.round(Number(input.unanswered_remaining))) : null;
  const stopReason = str(input.stop_reason, 500) || null;
  // Claims this run still holds (not confirmed) go back, so the next run can take those threads.
  await supabaseService.from("claude_thread_claims").delete().eq("run_id", run.id).eq("skipped", false);
  await supabaseService.from("ai_reply_drafts").update({ status: "failed", internal_summary: "Körningen avslutades innan svaret bekräftades som skickat." }).eq("run_id", run.id).eq("status", "sending");
  const status = stopReason || (remaining ?? 0) > 0 ? "partial" : "completed";
  await supabaseService.from("claude_runs").update({ status, finished_at: new Date().toISOString(), unanswered_remaining: remaining, stop_reason: stopReason, notes: str(input.notes, 2000) || null }).eq("id", run.id);
  if (run.failed > 0) {
    await notify({ kind: "claude_problem", title: `${run.failed} svar kunde inte skickas`, body: "Claude försöker igen vid nästa körning. Se historiken.", link: "/admin/email/claude", dedupeKey: `claude_failed:${run.id}` });
  }
  return { ok: true, status };
}

export async function reportProblem(runIdRaw: unknown, message: unknown) {
  const run = await touchRun(runIdRaw);
  const text = str(message, 500) || "Okänt problem";
  await bump(run.id, "failed", 0, text);
  await notify({ kind: "claude_problem", title: "Claude rapporterar ett problem", body: text, link: "/admin/email/claude", dedupeKey: `claude_problem:${run.id}:${normalizeSearch(text).slice(0, 60)}` });
  return { ok: true };
}

// ------------------------------------------------------------------ triage

export async function triageThreads(runIdRaw: unknown, threads: unknown) {
  const run = await touchRun(runIdRaw);
  if (!Array.isArray(threads)) throw new ToolError("threads måste vara en lista");
  const list = threads.slice(0, 100).map((t: any) => ({
    thread_id: gmailId(t?.thread_id),
    latest_message_id: gmailId(t?.latest_message_id),
    latest_from_us: t?.latest_from_us === true,
    from: normalizeEmail(parseAddress(str(t?.latest_from, 300)) || ""),
    date: Date.parse(str(t?.latest_date, 100)) || 0,
  }));
  // Contact-form mails all come from kontakt@: each belongs to the customer who filled in the form.
  const forms = list.filter((t) => t.from === CONTACT_FORM_SENDER);
  if (forms.length) {
    const subs = await loadSubmissions(forms.map((t) => t.date));
    for (const t of forms) {
      t.latest_from_us = false;
      t.from = normalizeEmail(matchSubmission(subs, t.date)?.email ?? "");
    }
  }
  const ids = list.map((t) => t.thread_id);
  const nowIso = new Date().toISOString();
  const [{ data: claims }, { data: convs }, { data: known }] = await Promise.all([
    supabaseService.from("claude_thread_claims").select("gmail_thread_id, run_id, gmail_message_id, skipped, expires_at").in("gmail_thread_id", ids),
    supabaseService.from("email_conversations").select("id, gmail_thread_id, last_outbound_at").in("gmail_thread_id", ids),
    supabaseService.from("email_messages").select("id, provider_id, conversation_id, sent_at, created_at").in("provider_id", list.map((t) => `gmail:${t.latest_message_id}`)),
  ]);
  const claimBy = new Map((claims ?? []).map((c: any) => [c.gmail_thread_id, c]));
  const convBy = new Map((convs ?? []).map((c: any) => [c.gmail_thread_id, c]));
  const knownBy = new Map((known ?? []).map((m: any) => [String(m.provider_id).slice(6), m]));
  const knownIds = (known ?? []).map((m: any) => m.id);
  const { data: waiting } = knownIds.length
    ? await supabaseService.from("ai_reply_drafts").select("inbound_message_id, status, approval_reasons").in("inbound_message_id", knownIds).in("status", ["pending_approval", "approved"])
    : { data: [] as any[] };
  const settings = await getEmailSettings({ fresh: true });
  // A draft that was only held because test mode was on is answered anew once test mode is off,
  // so no customer is left waiting on a test-mode draft.
  const testOnly = (d: any) => d.status === "pending_approval" && !settings.testMode && ((d.approval_reasons ?? []) as string[]).every((r) => r === "test_mode");
  const waitingFor = new Set((waiting ?? []).filter((d: any) => !testOnly(d)).map((d: any) => d.inbound_message_id));
  const staleTestDraft = new Set((waiting ?? []).filter(testOnly).map((d: any) => d.inbound_message_id));

  const out = list.map((t) => {
    const claim = claimBy.get(t.thread_id);
    const conv = convBy.get(t.thread_id);
    const msg = knownBy.get(t.latest_message_id);
    if (t.latest_from_us) {
      // Our message is newest: answered. Sync it into admin if we have not seen it yet.
      return { thread_id: t.thread_id, action: conv && !msg ? "sync" : "none", reason: conv && !msg ? "Besvarad i Gmail, inte registrerad i admin: anropa prepare_thread" : "Redan besvarad" };
    }
    if (claim?.skipped && claim.gmail_message_id === t.latest_message_id) return { thread_id: t.thread_id, action: "none", reason: "Inget kundmejl (överhoppat tidigare)" };
    if (claim && !claim.skipped && claim.run_id !== run.id && claim.expires_at > nowIso) return { thread_id: t.thread_id, action: "none", reason: "Hanteras av en annan körning" };
    if (msg && waitingFor.has(msg.id)) return { thread_id: t.thread_id, action: "none", reason: "Svaret väntar på ägarens godkännande" };
    if (msg && staleTestDraft.has(msg.id)) return { thread_id: t.thread_id, action: "handle", reason: "Utkast från testläget, inte skickat. Ta bort det gamla Gmail-utkastet i tråden (list_drafts med to:kundens adress, delete_draft för utkastet med samma threadId) och svara nu." };
    if (msg && conv?.last_outbound_at && conv.last_outbound_at > (msg.sent_at ?? msg.created_at)) return { thread_id: t.thread_id, action: "none", reason: "Besvarad från adminpanelen" };
    return { thread_id: t.thread_id, action: "handle", reason: "Obesvarat kundmejl" };
  });
  // Several open threads from the same customer: one combined answer, in the thread with the newest
  // message. The older ones are only registered (merge), so the customer never gets the same reply twice.
  const byId = new Map(list.map((t) => [t.thread_id, t]));
  const groups = new Map<string, string[]>();
  for (const o of out) {
    const t = byId.get(o.thread_id)!;
    if (o.action !== "handle" || !t.from) continue;
    groups.set(t.from, [...(groups.get(t.from) ?? []), o.thread_id]);
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    const sorted = [...ids].sort((a, b) => byId.get(b)!.date - byId.get(a)!.date);
    const [main, ...older] = sorted;
    for (const o of out) {
      if (o.thread_id === main) Object.assign(o, { combine_with: older, reason: `Obesvarat kundmejl. Samma kund har även trådarna ${older.join(", ")}: anropa först prepare_thread med mirror_only true för dem, och svara sedan på allt i ett svar här.` });
      else if (older.includes(o.thread_id)) Object.assign(o, { action: "merge", reason: `Samma kund som tråd ${main}. Läs tråden och anropa prepare_thread med mirror_only true. Svara inte separat.` });
    }
  }
  await bump(run.id, "threads_checked", list.length);
  return { threads: out };
}

// ------------------------------------------------------------------ prepare

/** Records our own Gmail replies (Claude's, or the owner's typed in Gmail) in the admin inbox. */
async function syncOurMessages(conv: ConvRow, threadId: string, ours: GmailMessageInput[], settings: EmailSettings) {
  if (!ours.length) return;
  const ids = ours.map((m) => `gmail:${gmailId(m.id)}`);
  const { data: existing } = await supabaseService.from("email_messages").select("provider_id").in("provider_id", ids);
  const have = new Set((existing ?? []).map((m: any) => m.provider_id));
  const { data: drafts } = await supabaseService
    .from("ai_reply_drafts")
    .select("id, status, reply_text, final_text, decided_by, created_at")
    .eq("gmail_thread_id", threadId)
    .in("status", ["sending", "failed", "pending_approval", "approved"])
    .order("created_at", { ascending: false })
    .limit(10);
  for (const m of ours) {
    const providerId = `gmail:${gmailId(m.id)}`;
    if (have.has(providerId)) continue;
    const text = str(m.text, 100_000);
    const mine = (drafts ?? []).find((d: any) => sameReply(text, d.final_text || d.reply_text || ""));
    const sentAt = iso(m.date) ?? new Date().toISOString();
    const { data: row } = await supabaseService
      .from("email_messages")
      .insert({
        direction: "outbound",
        conversation_id: conv.id,
        customer_id: conv.customer_id,
        order_id: conv.order_id,
        from_email: parseAddress(m.from) || settings.ai.gmailAddress || settings.replyTo,
        to_email: conv.customer_email,
        subject: str(m.subject, 500) || replySubject(conv.subject),
        text_body: text,
        template_key: "support_reply",
        automation_key: mine && !mine.decided_by && mine.status !== "pending_approval" ? "ai_auto_reply" : "support_reply",
        sent_by: mine ? "ai" : "manual",
        status: "sent",
        provider_id: providerId,
        message_id_header: str(m.message_id_header, 300) || null,
        is_auto_reply: !!mine && !mine.decided_by && mine.status !== "pending_approval",
        sent_at: sentAt,
        search_text: normalizeSearch(`${conv.customer_email} ${m.subject ?? ""} ${text.slice(0, 2000)}`).slice(0, 4000),
      })
      .select("id")
      .single();
    if (mine && row) {
      const auto = !mine.decided_by && mine.status !== "pending_approval";
      await supabaseService.from("ai_reply_drafts").update({ status: auto ? "auto_sent" : "sent", final_text: text, decided_at: sentAt, sent_message_id: row.id, gmail_message_id: gmailId(m.id) }).eq("id", mine.id);
    }
  }
  // Whatever was still waiting in this thread is out of date once we have replied.
  await supabaseService.from("ai_reply_drafts").update({ status: "superseded" }).eq("gmail_thread_id", threadId).in("status", ["sending", "failed", "pending_approval", "approved"]);
  await supabaseService.from("email_conversations").update({ needs_reply: false, awaiting_approval: false, status: conv.status === "closed" ? "closed" : "pending" }).eq("id", conv.id);
  await refreshConversation(conv.id);
}

export async function prepareThread(runIdRaw: unknown, threadIdRaw: unknown, messagesRaw: unknown, mirrorOnly = false) {
  const run = await touchRun(runIdRaw);
  const threadId = gmailId(threadIdRaw);
  if (!Array.isArray(messagesRaw) || !messagesRaw.length) throw new ToolError("messages måste innehålla minst ett meddelande");
  const settings = await getEmailSettings({ fresh: true });
  const own = ownAddresses(settings);
  const messages = (await unwrapContactForm((messagesRaw as GmailMessageInput[]).slice(-30))).map((m) => ({ ...m, id: gmailId(m?.id), from_us: isFromUs(m, own) }));
  // A placeholder instead of the real text would be stored in the inbox for good (messages are
  // deduped on their Gmail id), so refuse it and let Claude read the thread properly.
  if (messages.some((m) => !m.from_us && /^\s*\(?\s*(stor|lång|large|long)\s+(tråd|thread)/i.test(str(m.text, 200)))) {
    throw new ToolError("Skicka meddelandenas riktiga text, inte en platshållare. Läs en stor tråd från filen med jq och skicka de 10 senaste meddelandena.");
  }
  messages.sort((a, b) => (Date.parse(str(a.date, 100)) || 0) - (Date.parse(str(b.date, 100)) || 0));
  const latest = messages[messages.length - 1];
  let conv = await convForThread(threadId);

  if (latest.from_us) {
    if (conv) await syncOurMessages(conv, threadId, messages.filter((m) => m.from_us), settings);
    await releaseClaim(threadId, run.id);
    return { action: "none", reason: "Tråden är redan besvarad. Registrerad i adminpanelen." };
  }

  const customer = parseAddress(latest.from);
  if (!isValidEmail(customer)) return { action: "none", reason: "Ogiltig avsändaradress" };
  if (isAutomatedSender(customer, settings.inbound.ignoreSenders)) {
    await recordSkip(run.id, threadId, latest.id, "Automatisk avsändare");
    return { action: "none", reason: "Automatisk avsändare, inget kundmejl" };
  }
  // Customers the owner handles by hand are never answered.
  if (settings.ai.noReplyCustomers.includes(customer)) {
    await recordSkip(run.id, threadId, latest.id, "Ägaren svarar själv");
    return { action: "none", reason: "Ägaren svarar den här kunden själv. Svara inte." };
  }
  // A conversation cannot go on forever: after maxAutoRepliesPerCustomer replies in LOOKBACK_DAYS
  // Claude stops answering. It reads the mail and flags the owner only if something needs them.
  const klarnaDone = await hasKlarnaReply(customer);
  if (!klarnaDone && (await customerReplyCount(customer)) >= settings.ai.maxAutoRepliesPerCustomer) {
    return { action: "owner_check", reason: `Kunden har redan fått ${settings.ai.maxAutoRepliesPerCustomer} svar de senaste ${LOOKBACK_DAYS} dagarna. Svara inte. Anropa skip_thread med latest_message_id ${latest.id} och needs_owner true bara om ägaren behöver kolla på mejlet, annars false.` };
  }
  // The owner's rule: customer e-mails unanswered for more than LOOKBACK_DAYS are left as they are.
  const latestMs = Date.parse(str(latest.date, 100));
  if (Number.isFinite(latestMs) && Date.now() - latestMs > LOOKBACK_DAYS * 86_400_000) {
    await recordSkip(run.id, threadId, latest.id, `Äldre än ${LOOKBACK_DAYS} dagar`);
    return { action: "none", reason: `Kundmejlet är äldre än ${LOOKBACK_DAYS} dagar och lämnas utan svar` };
  }

  // Mirror the customer's messages (deduped on the Gmail id) in the admin inbox.
  let latestInboundId: string | null = null;
  for (const m of messages.filter((x) => !x.from_us)) {
    const from = parseAddress(m.from);
    const replyTo = m.reply_to ? parseAddress(m.reply_to) : null;
    const res = await ingestInbound({
      from,
      fromName: str(m.from_name, 200) || null,
      to: (m.to ?? []).map(parseAddress).filter(Boolean),
      cc: (m.cc ?? []).map(parseAddress).filter(Boolean),
      subject: str(m.subject, 500),
      text: str(m.text, 100_000),
      messageId: str(m.message_id_header, 300) || null,
      inReplyTo: str(m.in_reply_to, 300) || null,
      receivedAt: iso(m.date),
      providerId: `gmail:${m.id}`,
      source: "email",
      // Gmail delivered it to the inbox (not spam); a Reply-To elsewhere is not trusted.
      trustedSender: !replyTo || replyTo === from,
      conversationId: conv?.id ?? null,
      attachments: [],
    });
    if (res.conversationId && !conv) {
      await supabaseService.from("email_conversations").update({ gmail_thread_id: threadId }).eq("id", res.conversationId).is("gmail_thread_id", null);
      conv = await loadConv(res.conversationId);
    }
    if (m.id === latest.id) latestInboundId = res.messageId ?? null;
  }
  if (!conv) return { action: "none", reason: "Mejlet kunde inte registreras (ignorerad avsändare)" };
  if (messages.some((m) => m.from_us)) await syncOurMessagesKeepOpen(conv, threadId, messages.filter((m) => m.from_us), settings);

  // Answered from the admin inbox (Resend) after this message? Then Gmail just does not show it.
  const latestAt = iso(latest.date);
  const fresh = await loadConv(conv.id);
  if (fresh?.last_outbound_at && latestAt && fresh.last_outbound_at > latestAt) return { action: "none", reason: "Besvarad från adminpanelen" };

  if (latestInboundId) {
    const { data: waiting } = await supabaseService.from("ai_reply_drafts").select("id, status, approval_reasons").eq("inbound_message_id", latestInboundId).in("status", ["pending_approval", "approved"]);
    // A draft held only because test mode was on is replaced by a new answer once test mode is off.
    const testOnly = (d: any) => d.status === "pending_approval" && !settings.testMode && ((d.approval_reasons ?? []) as string[]).every((r) => r === "test_mode");
    const stale = (waiting ?? []).filter(testOnly);
    if (stale.length) await supabaseService.from("ai_reply_drafts").update({ status: "superseded" }).in("id", stale.map((d: any) => d.id));
    if ((waiting ?? []).some((d: any) => !testOnly(d))) return { action: "none", reason: "Ett svar väntar redan på ägarens godkännande" };
  }

  // The customer often writes the same thing in the form and by e-mail. If we have answered in any
  // thread since this message, it is answered: never a second reply to the same question.
  if (latestAt && (await repliedElsewhereSince(customer, conv.id, latestAt))) {
    await supabaseService.from("email_conversations").update({ needs_reply: false }).eq("id", conv.id);
    await recordSkip(run.id, threadId, latest.id, "Besvarad i en annan tråd");
    return { action: "none", reason: "Kunden har redan fått svar i en annan tråd efter det här mejlet" };
  }

  if (mirrorOnly) {
    await recordSkip(run.id, threadId, latest.id, "Besvaras i kundens nyaste tråd");
    return { action: "none", reason: "Registrerad. Besvaras tillsammans med kundens nyaste tråd." };
  }

  // Return of an old order: the customer gets the Klarna reply and nothing more. The owner is flagged.
  if (klarnaDone) {
    await notify({
      kind: "owner_action",
      priority: "high",
      title: `${conv.customer_name ?? conv.customer_email} har skrivit igen om sin retur`,
      body: `${str(latest.text, 300).trim()}\nKunden har redan fått mejlet om Klarna. Claude svarar inte mer.`,
      link: `/admin/email/inkorg/${conv.id}`,
      dedupeKey: `klarna_followup:${latest.id}`,
    });
    await recordSkip(run.id, threadId, latest.id, "Har redan fått mejlet om Klarna, ägaren flaggad");
    return { action: "none", reason: "Kunden har redan fått mejlet om Klarna. Svara inte. Ägaren är flaggad." };
  }

  const { data: claimed, error: claimError } = await supabaseService.rpc("claude_claim_thread", { p_thread: threadId, p_run: run.id, p_message: latest.id, p_minutes: CLAIM_MINUTES });
  if (claimError) throw new ToolError(`Kunde inte reservera tråden: ${claimError.message}`);
  if (!claimed) return { action: "none", reason: "Tråden hanteras av en annan körning" };
  await supabaseService.from("claude_thread_claims").update({ conversation_id: conv.id }).eq("gmail_thread_id", threadId);

  // Written from another address than the order's: find the order ourselves (never ask the customer).
  const matched = conv.identity_verified ? null : await matchConversationOrder(conv.id).catch(() => null);
  const c = (await loadConv(conv.id))!;
  if (c.identity_verified || matched) await refreshOrderTracking(c.order_id);
  const [facts, history, siblings] = await Promise.all([gatherFacts(c), threadText(c.id, 16), siblingThreads(c)]);
  const replyTo = latest.reply_to ? parseAddress(latest.reply_to) : null;
  return {
    action: "reply",
    thread_id: threadId,
    conversation_id: c.id,
    reply_to_message_id: latest.id,
    reply_to_address: customer,
    reply_to_warning: replyTo && replyTo !== customer ? `Mejlet har Reply-To ${replyTo}, som skiljer sig från avsändaren. Svara bara till ${customer}.` : null,
    customer_first_name: (c.customer_name ?? "").trim().split(/\s+/)[0] || null,
    identity_verified: facts.identityVerified,
    facts: facts.text,
    history: siblings ? `${history.text}\n\n${siblings}` : history.text,
    test_mode_note: settings.testMode && !settings.testRecipients.map((t) => t.toLowerCase()).includes(customer) ? "Testläge: svaret blir ett Gmail-utkast, det skickas inte." : null,
  };
}

/**
 * The customer's other recent Gmail threads, so one reply covers everything the customer has asked
 * and never repeats what we already answered elsewhere.
 */
async function siblingThreads(c: ConvRow): Promise<string> {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const { data } = await supabaseService
    .from("email_conversations")
    .select("id, subject, last_inbound_at")
    .ilike("customer_email", c.customer_email)
    .neq("id", c.id)
    .not("gmail_thread_id", "is", null)
    .gte("last_inbound_at", since)
    .order("last_inbound_at", { ascending: false })
    .limit(3);
  if (!data?.length) return "";
  const parts = await Promise.all(data.map(async (s: any) => `Tråd "${s.subject ?? ""}":\n${(await threadText(s.id, 6)).text}`));
  return `KUNDENS ANDRA MEJLTRÅDAR (senaste ${LOOKBACK_DAYS} dagarna). Besvara allt kunden har frågat i ett enda svar, och upprepa inte det vi redan har svarat i en annan tråd:\n\n${parts.join("\n\n")}`;
}

async function repliedElsewhereSince(customer: string, convId: string, since: string): Promise<boolean> {
  const { count } = await supabaseService
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .eq("direction", "outbound")
    .eq("template_key", "support_reply")
    .eq("status", "sent")
    .ilike("to_email", customer)
    .neq("conversation_id", convId)
    .gt("sent_at", since);
  return (count ?? 0) > 0;
}

/** Has the customer already got the one reply about returning an old order, in any thread? */
async function hasKlarnaReply(customer: string): Promise<boolean> {
  const { data: sent } = await supabaseService
    .from("email_messages")
    .select("text_body")
    .eq("direction", "outbound")
    .eq("template_key", "support_reply")
    .eq("status", "sent")
    .ilike("to_email", customer)
    .ilike("text_body", "%klarna%")
    .limit(50);
  if ((sent ?? []).some((m: any) => isKlarnaReply(m.text_body))) return true;
  // Replies in other languages are found through the draft they were sent from.
  const { data: convs } = await supabaseService.from("email_conversations").select("id").ilike("customer_email", customer).limit(100);
  const ids = (convs ?? []).map((c: any) => c.id as string);
  if (!ids.length) return false;
  const { count } = await supabaseService
    .from("ai_reply_drafts")
    .select("id", { count: "exact", head: true })
    .in("conversation_id", ids)
    .in("status", ["auto_sent", "sent"])
    .eq("category", "return")
    .like("facts->>text", `%${OLD_ORDER_MARK}%`);
  return (count ?? 0) > 0;
}

/** Replies Claude has sent to this customer (every thread) in the last LOOKBACK_DAYS. */
async function customerReplyCount(customer: string): Promise<number> {
  const { data: convs } = await supabaseService.from("email_conversations").select("id").ilike("customer_email", customer).limit(100);
  const ids = (convs ?? []).map((c: any) => c.id as string);
  if (!ids.length) return 0;
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const { count } = await supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).in("conversation_id", ids).in("status", ["auto_sent", "sent"]).gte("decided_at", since);
  return count ?? 0;
}

/** Like syncOurMessages, but for a thread where the customer has written again (stays open). */
async function syncOurMessagesKeepOpen(conv: ConvRow, threadId: string, ours: GmailMessageInput[], settings: EmailSettings) {
  const ids = ours.map((m) => `gmail:${m.id}`);
  const { data: existing } = await supabaseService.from("email_messages").select("provider_id").in("provider_id", ids);
  const have = new Set((existing ?? []).map((m: any) => m.provider_id));
  const missing = ours.filter((m) => !have.has(`gmail:${m.id}`));
  if (!missing.length) return;
  for (const m of missing) {
    const text = str(m.text, 100_000);
    await supabaseService.from("email_messages").insert({
      direction: "outbound",
      conversation_id: conv.id,
      customer_id: conv.customer_id,
      order_id: conv.order_id,
      from_email: parseAddress(m.from) || settings.ai.gmailAddress || settings.replyTo,
      to_email: conv.customer_email,
      subject: str(m.subject, 500) || replySubject(conv.subject),
      text_body: text,
      template_key: "support_reply",
      automation_key: "support_reply",
      sent_by: "manual",
      status: "sent",
      provider_id: `gmail:${m.id}`,
      sent_at: iso(m.date) ?? new Date().toISOString(),
      search_text: normalizeSearch(`${conv.customer_email} ${m.subject ?? ""} ${text.slice(0, 2000)}`).slice(0, 4000),
    });
  }
  await refreshConversation(conv.id);
}

export async function skipThread(runIdRaw: unknown, threadIdRaw: unknown, messageIdRaw: unknown, reason: unknown, needsOwner = false) {
  const run = await touchRun(runIdRaw);
  const threadId = gmailId(threadIdRaw);
  const messageId = gmailId(messageIdRaw);
  if (needsOwner) {
    const conv = await convForThread(threadId);
    await notify({
      kind: "owner_action",
      priority: "high",
      title: `${conv?.customer_name ?? conv?.customer_email ?? "En kund"} behöver svar från dig`,
      body: `${str(reason, 200) || "Kunden har skrivit igen."}\nClaude svarar inte mer den här kunden. Mejlet finns i Gmail.`,
      link: conv ? `/admin/email/inkorg/${conv.id}` : "/admin/email/claude",
      dedupeKey: `owner_check:${messageId}`,
    });
  }
  return recordSkip(run.id, threadId, messageId, reason);
}

async function recordSkip(runId: string, threadId: string, messageId: string, reason: unknown) {
  await supabaseService.from("claude_thread_claims").upsert({
    gmail_thread_id: threadId,
    run_id: runId,
    gmail_message_id: messageId,
    skipped: true,
    skip_reason: str(reason, 200) || "Inget kundmejl",
    claimed_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 3650 * 86_400_000).toISOString(),
  });
  await bump(runId, "skipped");
  return { ok: true };
}

// ------------------------------------------------------------------ submit / confirm

export async function submitReply(runIdRaw: unknown, input: Record<string, unknown>) {
  const run = await touchRun(runIdRaw);
  const threadId = gmailId(input.thread_id);
  const claim = await heldClaim(run.id, threadId);
  if (!claim.conversation_id) throw new ToolError("Tråden saknar konversation. Anropa prepare_thread igen.");
  const conv = await loadConv(claim.conversation_id);
  if (!conv) throw new ToolError("Konversationen finns inte");
  const settings = await getEmailSettings({ fresh: true });
  const ai = settings.ai;

  const category = (AI_CATEGORIES.some(([k]) => k === input.category) ? input.category : "other") as AiCategory;
  const sentiment = ["positive", "neutral", "negative", "very_negative"].includes(String(input.sentiment)) ? String(input.sentiment) : "neutral";
  const confidence = Math.max(0, Math.min(1, Number(input.confidence) || 0));
  const raised = Array.isArray(input.raised_rules) ? input.raised_rules.map((r) => str(r, 40)) : [];
  const missing = Array.isArray(input.missing_info) ? input.missing_info.map((s) => str(s, 200)).slice(0, 10) : [];
  const ownerAction = str(input.owner_action, 1000).trim() || null;
  const summary = str(input.internal_summary, 1000);
  const attempt = Math.max(1, Math.round(Number(input.attempt) || 1));
  const reply = cleanReply(str(input.reply, 20_000));

  const facts = await gatherFacts(conv);
  const { data: asked } = await supabaseService.from("email_messages").select("subject, text_body").eq("provider_id", `gmail:${claim.gmail_message_id}`).maybeSingle();
  const guards: GmailDecisionInput["guardReasons"] = guardReply(reply, facts.allowedRefs);
  if (asked && offTopicDelivery(category, stripQuoted(asked.text_body ?? ""), reply)) guards.push("off_topic_delivery");
  if (isOldOrderReturn(category, facts.text) && offersPartialRefund(reply)) guards.push("old_order_offer");
  if (negativeTone(category, reply)) guards.push("negative_tone");
  const lookback = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const [{ count: autoCount }, { count: humanReplies }, { count: ownerReplies }] = await Promise.all([
    supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).eq("conversation_id", conv.id).eq("status", "auto_sent"),
    supabaseService.from("email_messages").select("id", { count: "exact", head: true }).eq("direction", "outbound").ilike("to_email", conv.customer_email).in("sent_by", ["manual", "ai"]),
    supabaseService.from("email_messages").select("id", { count: "exact", head: true }).eq("direction", "outbound").ilike("to_email", conv.customer_email).eq("sent_by", "manual").gte("created_at", lookback),
  ]);

  const decision = decideGmail({
    ai,
    testMode: settings.testMode,
    testRecipients: settings.testRecipients,
    recipient: conv.customer_email,
    category,
    sentiment,
    confidence,
    raised,
    missingInfo: missing,
    identityVerified: facts.identityVerified,
    firstContact: (humanReplies ?? 0) === 0,
    autoRepliesInThread: autoCount ?? 0,
    ownerRepliedRecently: (ownerReplies ?? 0) > 0 || input.owner_replied_recently === true,
    guardReasons: guards,
    replyLength: reply.length,
    attempt,
  });
  const label = (r: string) => (GMAIL_SYSTEM_REASONS as Record<string, string>)[r] ?? reasonLabel(r);

  if (decision.action === "revise") {
    return { action: "revise", attempt_next: attempt + 1, reasons: decision.reasons.map(label), hint: "Rätta det som står i reasons. Ta bort eller rätta det som inte finns i fakta (länkar, ordernummer, spårningsnummer), skriv allt på svenska utan kinesiska tecken, håll tonen positiv och lugnande och skicka in igen." };
  }
  if (decision.action === "skip") {
    await releaseClaim(threadId, run.id);
    await supabaseService.from("email_conversations").update({ category, sentiment }).eq("id", conv.id);
    return { action: "none", reason: "Manuellt läge för den här ärendetypen: ägaren svarar själv. Skicka inget." };
  }

  const { data: inbound } = await supabaseService.from("email_messages").select("id").eq("provider_id", `gmail:${claim.gmail_message_id}`).maybeSingle();
  await supabaseService.from("ai_reply_drafts").update({ status: "superseded" }).eq("conversation_id", conv.id).in("status", ["pending_approval", "manual_only", "failed"]);
  const { data: draft, error } = await supabaseService
    .from("ai_reply_drafts")
    .insert({
      conversation_id: conv.id,
      inbound_message_id: inbound?.id ?? null,
      status: decision.action === "send" ? "sending" : "pending_approval",
      category,
      language: str(input.language, 10),
      sentiment,
      confidence,
      reply_text: reply,
      internal_summary: summary,
      approval_reasons: decision.reasons,
      missing_info: missing,
      identity_verified: facts.identityVerified,
      matched_order_id: facts.orderId,
      facts: { text: facts.text, owner_rules: decision.ownerRules },
      mode: decision.mode,
      model: MODEL_LABEL,
      cost_usd: 0,
      estimated_cost_usd: 0,
      channel: "gmail",
      gmail_thread_id: threadId,
      owner_action: ownerAction,
      run_id: run.id,
    })
    .select("id")
    .single();
  if (error || !draft) throw new ToolError(`Kunde inte spara svaret: ${error?.message ?? "okänt fel"}`);
  await supabaseService.from("claude_thread_claims").update({ draft_id: draft.id, expires_at: new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString() }).eq("gmail_thread_id", threadId).eq("run_id", run.id);

  const urgent = decision.ownerRules.some((r) => URGENT_RULES.has(r));
  const high = decision.ownerRules.some((r) => ["very_unhappy", "serious_complaint", "lost_parcel", "complaint"].includes(r));
  await supabaseService
    .from("email_conversations")
    .update({ category, sentiment, priority: urgent ? "urgent" : high && conv.priority !== "urgent" ? "high" : conv.priority })
    .eq("id", conv.id);

  return {
    action: decision.action,
    draft_id: draft.id,
    text: reply,
    reply_to_address: conv.customer_email,
    reply_to_message_id: claim.gmail_message_id,
    reasons: decision.reasons.map(label),
    next: decision.action === "send" ? "Svara i Gmail-tråden med exakt texten, och anropa sedan confirm_reply med outcome sent." : "Skapa ett Gmail-utkast i tråden med exakt texten, och anropa sedan confirm_reply med outcome drafted.",
  };
}

export async function confirmReply(runIdRaw: unknown, input: Record<string, unknown>) {
  const run = await touchRun(runIdRaw);
  const draftId = str(input.draft_id, 64);
  const outcome = str(input.outcome, 30);
  const { data: draft } = await supabaseService.from("ai_reply_drafts").select("*").eq("id", draftId).eq("channel", "gmail").maybeSingle();
  if (!draft) throw new ToolError("Svaret finns inte");
  if (draft.run_id !== run.id) throw new ToolError("Svaret hör till en annan körning");
  const conv = await loadConv(draft.conversation_id);
  if (!conv) throw new ToolError("Konversationen finns inte");
  const settings = await getEmailSettings();
  const threadId = draft.gmail_thread_id as string;
  const text = (draft.final_text || draft.reply_text) as string;
  const nowIso = new Date().toISOString();
  const link = `/admin/email/inkorg/${conv.id}`;

  if (outcome === "sent") {
    if (!["sending", "pending_approval", "approved"].includes(draft.status)) throw new ToolError(`Svaret har redan status ${draft.status}`);
    const gid = gmailId(input.gmail_message_id);
    const auto = !draft.decided_by;
    let messageId: string | null = null;
    const { data: existing } = await supabaseService.from("email_messages").select("id").eq("provider_id", `gmail:${gid}`).maybeSingle();
    if (existing) messageId = existing.id;
    else {
      const { data: row, error } = await supabaseService
        .from("email_messages")
        .insert({
          direction: "outbound",
          conversation_id: conv.id,
          customer_id: conv.customer_id,
          order_id: conv.order_id,
          from_email: settings.ai.gmailAddress || settings.replyTo,
          to_email: conv.customer_email,
          subject: replySubject(conv.subject),
          text_body: text,
          template_key: "support_reply",
          automation_key: auto ? "ai_auto_reply" : "support_reply",
          sent_by: "ai",
          admin_id: draft.decided_by ?? null,
          status: "sent",
          provider_id: `gmail:${gid}`,
          is_auto_reply: auto,
          sent_at: nowIso,
          search_text: normalizeSearch(`${conv.customer_email} ${conv.subject} ${text.slice(0, 2000)}`).slice(0, 4000),
        })
        .select("id")
        .single();
      if (error || !row) throw new ToolError(`Svaret skickades men kunde inte registreras: ${error?.message}. Anropa confirm_reply igen.`);
      messageId = row.id;
    }
    await supabaseService.from("ai_reply_drafts").update({ status: auto ? "auto_sent" : "sent", final_text: text, decided_at: nowIso, sent_message_id: messageId, gmail_message_id: gid }).eq("id", draft.id);
    await supabaseService.from("email_conversations").update({ status: conv.status === "closed" ? "closed" : "pending", needs_reply: false, awaiting_approval: false, auto_handled: auto ? true : conv.auto_handled }).eq("id", conv.id);
    // The customer's other open threads were part of this answer (their messages were in the history).
    await supabaseService
      .from("email_conversations")
      .update({ needs_reply: false })
      .ilike("customer_email", conv.customer_email)
      .neq("id", conv.id)
      .eq("needs_reply", true)
      .lte("last_inbound_at", draft.created_at);
    await refreshConversation(conv.id);
    await releaseClaim(threadId, run.id);
    await bump(run.id, "replied");
    const ownerRules = ((draft.facts as any)?.owner_rules ?? []) as string[];
    // Returns of old orders: the owner contacts the customer from here on, so always flag them.
    const oldReturn = isOldOrderReturn(draft.category, (draft.facts as any)?.text);
    if (oldReturn || draft.owner_action || ownerRules.length) {
      await notify({
        kind: "owner_action",
        priority: ownerRules.some((r) => URGENT_RULES.has(r)) ? "urgent" : "high",
        title: `Claude har svarat ${conv.customer_name ?? conv.customer_email} – din åtgärd behövs`,
        body: [oldReturn ? "Retur av gammal order. Kunden har fått mejlet om Klarna och Claude svarar inte mer. Kontakta kunden om returen." : "", draft.owner_action, draft.internal_summary, ownerRules.length ? `Gäller: ${ownerRules.map(reasonLabel).join(", ")}` : ""].filter(Boolean).join("\n"),
        link,
        dedupeKey: `owner_action:${draft.id}`,
      });
    }
    return { ok: true, recorded: true };
  }

  if (outcome === "drafted") {
    const gid = input.gmail_message_id ? gmailId(input.gmail_message_id) : null;
    await supabaseService.from("ai_reply_drafts").update({ status: "pending_approval", gmail_message_id: gid }).eq("id", draft.id);
    await supabaseService.from("email_conversations").update({ awaiting_approval: true, needs_reply: true }).eq("id", conv.id);
    await releaseClaim(threadId, run.id);
    await bump(run.id, "drafted");
    const reasons = ((draft.approval_reasons ?? []) as string[]).map((r) => (GMAIL_SYSTEM_REASONS as Record<string, string>)[r] ?? reasonLabel(r));
    await notify({
      kind: "awaiting_approval",
      title: `Svar till ${conv.customer_name ?? conv.customer_email} väntar på dig`,
      body: `${draft.internal_summary ?? ""}\n${draft.owner_action ? `Åtgärd: ${draft.owner_action}\n` : ""}Skäl: ${reasons.join(", ") || "läget kräver godkännande"}. Utkastet finns i Gmail-tråden och under Godkännande.`,
      link: "/admin/email/godkannande",
      dedupeKey: `draft:${draft.id}`,
    });
    return { ok: true, recorded: true };
  }

  if (outcome === "already_answered") {
    await supabaseService.from("ai_reply_drafts").update({ status: "superseded" }).eq("id", draft.id);
    await releaseClaim(threadId, run.id);
    return { ok: true };
  }

  if (outcome === "failed") {
    const err = str(input.error, 500) || "Okänt fel";
    await supabaseService.from("ai_reply_drafts").update({ status: draft.decided_by ? "approved" : "failed", internal_summary: `${draft.internal_summary ?? ""}\nSkicket misslyckades: ${err}`.trim() }).eq("id", draft.id);
    await releaseClaim(threadId, run.id);
    await bump(run.id, "failed", 1, `${conv.customer_email}: ${err}`);
    return { ok: true, note: "Ärendet tas om vid nästa körning." };
  }
  throw new ToolError("outcome måste vara sent, drafted, already_answered eller failed");
}

/** An answer the owner approved in admin: Claude sends it from Gmail in this run. */
export async function startApprovedSend(runIdRaw: unknown, draftIdRaw: unknown) {
  const run = await touchRun(runIdRaw);
  const { data: draft } = await supabaseService.from("ai_reply_drafts").select("id, status, gmail_thread_id, conversation_id, final_text, reply_text").eq("id", str(draftIdRaw, 64)).eq("channel", "gmail").maybeSingle();
  if (!draft || draft.status !== "approved" || !draft.gmail_thread_id) return { proceed: false, reason: "Svaret är inte längre godkänt för att skickas" };
  const { data: claimed } = await supabaseService.rpc("claude_claim_thread", { p_thread: draft.gmail_thread_id, p_run: run.id, p_message: `approved-${draft.id}`, p_minutes: CLAIM_MINUTES });
  if (!claimed) return { proceed: false, reason: "Tråden hanteras av en annan körning" };
  await supabaseService.from("claude_thread_claims").update({ draft_id: draft.id, conversation_id: draft.conversation_id }).eq("gmail_thread_id", draft.gmail_thread_id);
  await supabaseService.from("ai_reply_drafts").update({ status: "sending", run_id: run.id }).eq("id", draft.id).eq("status", "approved");
  const conv = await loadConv(draft.conversation_id);
  return { proceed: true, draft_id: draft.id, thread_id: draft.gmail_thread_id, reply_to_address: conv?.customer_email ?? null, text: draft.final_text || draft.reply_text };
}

// ------------------------------------------------------------------ lookups

/**
 * Fresh data before Claude answers: the order is re-read from Shopify (payment, refunds,
 * cancellation, shipments -- in case a webhook was missed) and the carrier status is checked
 * (within the last 30 minutes). Both are time-boxed and never block the answer.
 */
async function refreshOrderTracking(orderId: string | null) {
  if (!orderId) return;
  await refreshOrderFromShopify(orderId);
  await pollShipments({ orderId, maxAgeMinutes: 30, limit: 5, budgetMs: 12_000 }).catch((e) => console.error("refreshOrderTracking failed", e));
}

async function refreshOrderFromShopify(orderId: string) {
  try {
    const { data: o } = await supabaseService.from("orders").select("shopify_id").eq("id", orderId).maybeSingle();
    const sid = String(o?.shopify_id ?? "").replace(/\D/g, "");
    if (!sid) return;
    const gid = `gid://shopify/Order/${sid}`;
    const store = await storeForNode(gid);
    if (!store) return;
    await Promise.race([syncSingleShopifyOrder(gid, store), new Promise((r) => setTimeout(r, 10_000))]);
  } catch (e) {
    console.error("refreshOrderFromShopify failed", e);
  }
}

export async function orderDetails(runIdRaw: unknown, threadIdRaw: unknown, orderNumberRaw: unknown) {
  const run = await touchRun(runIdRaw);
  const claim = await heldClaim(run.id, gmailId(threadIdRaw));
  const conv = claim.conversation_id ? await loadConv(claim.conversation_id) : null;
  if (!conv) throw new ToolError("Konversationen finns inte");
  const matched = conv.identity_verified ? null : await matchConversationOrder(conv.id).catch(() => null);
  if (!conv.identity_verified && !matched) return { found: false, reason: "Ingen order hittades för kunden. Lämna inga orderuppgifter och be inte kunden skriva från en annan adress. Skriv i owner_action att ägaren behöver leta upp ordern." };
  const customerEmail = matched ? matched.orderEmail : conv.customer_email;
  const n = str(orderNumberRaw, 20).replace(/[^\d]/g, "");
  if (n.length < 3) return { found: false, reason: "Ogiltigt ordernummer" };
  const { data: o } = await supabaseService.from("orders").select("id, email").in("order_number", [n, `#${n}`]).is("hidden_at", null).limit(1).maybeSingle();
  if (!o || normalizeEmail(o.email ?? "") !== normalizeEmail(customerEmail)) return { found: false, reason: "Ingen order med det numret är registrerad på kunden." };
  await refreshOrderTracking(o.id);
  const ctx = await loadOrderContext(o.id);
  if (!ctx) return { found: false, reason: "Ordern kunde inte läsas" };
  const [dt, est] = await Promise.all([deliveryTimeLines(ctx).catch(() => [] as string[]), orderEstimateLines(ctx.id).catch(() => [] as string[])]);
  return { found: true, order: displayOrderNumber(ctx.orderNumber), details: [...describeOrder(ctx).lines, ...(est.length ? ["", ...est] : []), ...(dt.length ? ["", ...dt] : [])].join("\n") };
}

export async function productInfo(runIdRaw: unknown, queryRaw: unknown) {
  await touchRun(runIdRaw);
  const q = str(queryRaw, 80).replace(/[%_,()]/g, " ").trim();
  if (q.length < 2) return { products: [] };
  const { data: products } = await supabaseService.from("products").select("id, title, handle, product_type, description_html").eq("status", "active").ilike("title", `%${q}%`).limit(5);
  const ids = (products ?? []).map((p: any) => p.id);
  const times = ids.length ? await deliveryTimesFor(ids).catch(() => new Map()) : new Map();
  const { data: variants } = ids.length
    ? await supabaseService.from("product_variants").select("product_id, title, option1, option2, option3, price, compare_at_price, inventory_quantity, inventory_policy, inventory_tracked").in("product_id", ids)
    : { data: [] as any[] };
  return {
    products: (products ?? []).map((p: any) => ({
      title: p.title,
      type: p.product_type ?? null,
      url: `${siteUrl()}/products/${p.handle}`,
      description: htmlToText(p.description_html ?? "").replace(/\n{3,}/g, "\n\n").slice(0, 1500),
      delivery_time: times.get(p.id) ? describeDeliveryTime(times.get(p.id)) : null,
      variants: (variants ?? [])
        .filter((v: any) => v.product_id === p.id)
        .slice(0, 20)
        .map((v: any) => ({
          variant: [v.option1, v.option2, v.option3].filter(Boolean).join(" / ") || v.title,
          price_sek: Number(v.price),
          in_stock: v.inventory_tracked === false || v.inventory_policy === "continue" || Number(v.inventory_quantity) > 0,
        })),
    })),
  };
}
