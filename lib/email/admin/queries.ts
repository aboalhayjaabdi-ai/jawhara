import { supabaseService } from "@/lib/supabase/service-client";
import { normalizeSearch } from "@/lib/email/system/format";
import { displayOrderNumber } from "@/lib/email/system/order-context";

if (typeof window !== "undefined") {
  throw new Error("lib/email/admin/queries.ts must never be imported into client code");
}

export const PAGE_SIZE = 30;

export type OverviewStats = {
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
  failed: number;
  test_blocked: number;
  opened: number;
  clicked: number;
  marketing_sent: number;
  inbound: number;
  conversations_new: number;
  replies_manual: number;
  replies_ai_approved: number;
  replies_ai_auto: number;
  drafts_rejected: number;
  ai_cost: number;
  ai_estimated: number;
  ai_calls: number;
  carts_abandoned: number;
  carts_reminded: number;
  carts_recovered: number;
  recovered_revenue: number;
  unsubscribes: number;
  median_first_response_minutes: number | null;
  open_conversations: number;
  unread_conversations: number;
  pending_drafts: number;
  failed_jobs: number;
  pending_jobs: number;
};

export async function overviewStats(from: Date, to: Date): Promise<OverviewStats> {
  const { data, error } = await supabaseService.rpc("email_overview_stats", { p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw new Error(`email_overview_stats: ${error.message}`);
  const raw = (data ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) out[k] = v === null ? null : Number(v);
  return out as OverviewStats;
}

export type AutomationStat = { automation_key: string; sent: number; delivered: number; bounced: number; failed: number; opened: number; clicked: number; test_blocked: number; last_at: string | null };

export async function automationStats(from: Date, to: Date): Promise<Map<string, AutomationStat>> {
  const { data, error } = await supabaseService.rpc("email_automation_stats", { p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw new Error(`email_automation_stats: ${error.message}`);
  const map = new Map<string, AutomationStat>();
  for (const r of (data ?? []) as any[]) {
    map.set(r.automation_key, {
      automation_key: r.automation_key,
      sent: Number(r.sent),
      delivered: Number(r.delivered),
      bounced: Number(r.bounced),
      failed: Number(r.failed),
      opened: Number(r.opened),
      clicked: Number(r.clicked),
      test_blocked: Number(r.test_blocked),
      last_at: r.last_at,
    });
  }
  return map;
}

export type ConversationListRow = {
  id: string;
  customer_email: string;
  customer_name: string | null;
  subject: string;
  status: "open" | "pending" | "closed";
  priority: string;
  is_read: boolean;
  archived_at: string | null;
  category: string | null;
  sentiment: string | null;
  order_id: string | null;
  identity_verified: boolean;
  needs_reply: boolean;
  awaiting_approval: boolean;
  source: string;
  tags: string[];
  message_count: number;
  last_message_at: string;
  snippet: string | null;
};

const CONV_COLS = "id, customer_email, customer_name, subject, status, priority, is_read, archived_at, category, sentiment, order_id, identity_verified, needs_reply, awaiting_approval, source, tags, message_count, last_message_at, snippet";

export type InboxFilter = { q?: string; view?: string; category?: string; priority?: string; page: number };

/** Escapes LIKE wildcards in user input. */
function likeSafe(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function listConversations(f: InboxFilter): Promise<{ rows: ConversationListRow[]; hasMore: boolean }> {
  const offset = (f.page - 1) * PAGE_SIZE;
  const q = normalizeSearch(f.q ?? "").trim();
  if (q.length >= 2) {
    const { data, error } = await supabaseService.rpc("email_search_conversations", { p_q: likeSafe(q), p_limit: PAGE_SIZE + 1, p_offset: offset, p_include_archived: f.view === "archived" || f.view === "all" });
    if (error) throw new Error(error.message);
    let rows = (data ?? []) as ConversationListRow[];
    if (f.category) rows = rows.filter((r) => r.category === f.category);
    return { rows: rows.slice(0, PAGE_SIZE), hasMore: (data ?? []).length > PAGE_SIZE };
  }
  let query = supabaseService.from("email_conversations").select(CONV_COLS).order("last_message_at", { ascending: false }).range(offset, offset + PAGE_SIZE);
  switch (f.view) {
    case "unread":
      query = query.eq("is_read", false).is("archived_at", null);
      break;
    case "needs_reply":
      query = query.eq("needs_reply", true).neq("status", "closed").is("archived_at", null);
      break;
    case "approval":
      query = query.eq("awaiting_approval", true).is("archived_at", null);
      break;
    case "pending":
      query = query.eq("status", "pending").is("archived_at", null);
      break;
    case "closed":
      query = query.eq("status", "closed").is("archived_at", null);
      break;
    case "archived":
      query = query.not("archived_at", "is", null);
      break;
    case "all":
      break;
    default:
      query = query.eq("status", "open").is("archived_at", null);
  }
  if (f.category) query = query.eq("category", f.category);
  if (f.priority) query = query.eq("priority", f.priority);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as ConversationListRow[];
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

export async function orderLabels(orderIds: Array<string | null>): Promise<Map<string, string>> {
  const ids = [...new Set(orderIds.filter(Boolean) as string[])];
  if (!ids.length) return new Map();
  const { data } = await supabaseService.from("orders").select("id, order_number").in("id", ids);
  return new Map((data ?? []).map((o) => [o.id, displayOrderNumber(o.order_number)]));
}

export type MessageRow = {
  id: string;
  direction: "inbound" | "outbound";
  from_email: string | null;
  from_name: string | null;
  to_email: string;
  subject: string;
  text_body: string | null;
  html: string | null;
  template_key: string | null;
  automation_key: string | null;
  sent_by: string;
  status: string;
  error: string | null;
  attachments: Array<{ filename: string; path?: string | null; contentType?: string; size?: number; blocked?: string | boolean }>;
  is_test: boolean;
  is_auto_reply: boolean;
  is_marketing: boolean;
  opened_at: string | null;
  clicked_at: string | null;
  delivered_at: string | null;
  sent_at: string | null;
  created_at: string;
  order_id: string | null;
  conversation_id: string | null;
  admin_id: string | null;
};

const MSG_COLS =
  "id, direction, from_email, from_name, to_email, subject, text_body, html, template_key, automation_key, sent_by, status, error, attachments, is_test, is_auto_reply, is_marketing, opened_at, clicked_at, delivered_at, sent_at, created_at, order_id, conversation_id, admin_id";

/** admin_users has no e-mail column; it lives on auth.users (same approach as the audit log). */
export async function adminEmails(): Promise<Map<string, string>> {
  const [{ data: admins }, { data: authUsers }] = await Promise.all([supabaseService.from("admin_users").select("id, auth_user_id"), supabaseService.auth.admin.listUsers()]);
  const byAuth = new Map((authUsers?.users ?? []).map((u) => [u.id, u.email ?? "Admin"]));
  return new Map((admins ?? []).map((a) => [a.id, byAuth.get(a.auth_user_id) ?? "Admin"]));
}

export async function getConversationDetail(id: string) {
  const { data: conv } = await supabaseService.from("email_conversations").select("*").eq("id", id).maybeSingle();
  if (!conv) return null;
  const [{ data: messages }, { data: notes }, { data: drafts }, { data: cases }, { data: earlier }] = await Promise.all([
    supabaseService.from("email_messages").select(MSG_COLS).eq("conversation_id", id).order("created_at", { ascending: true }).limit(200),
    supabaseService.from("email_conversation_notes").select("id, body, author_id, created_at").eq("conversation_id", id).order("created_at"),
    supabaseService.from("ai_reply_drafts").select("*").eq("conversation_id", id).order("created_at", { ascending: false }).limit(10),
    supabaseService.from("support_cases").select("*").or(`conversation_id.eq.${id}${conv.order_id ? `,order_id.eq.${conv.order_id}` : ""}`).order("created_at", { ascending: false }),
    supabaseService.from("email_conversations").select("id, subject, last_message_at, status").ilike("customer_email", conv.customer_email).neq("id", id).order("last_message_at", { ascending: false }).limit(5),
  ]);
  const authorIds = [...new Set([...(notes ?? []).map((n) => n.author_id), ...(messages ?? []).map((m: any) => m.admin_id)].filter(Boolean))];
  const adminNames = authorIds.length ? await adminEmails() : new Map<string, string>();
  return {
    conv,
    messages: (messages ?? []) as MessageRow[],
    notes: (notes ?? []).map((n) => ({ ...n, author: n.author_id ? adminNames.get(n.author_id) ?? "Admin" : "System" })),
    drafts: drafts ?? [],
    cases: cases ?? [],
    earlier: earlier ?? [],
    adminNames,
  };
}

export async function listMessages(f: { q?: string; status?: string; direction?: string; automation?: string; orderId?: string; page: number }): Promise<{ rows: MessageRow[]; hasMore: boolean }> {
  const offset = (f.page - 1) * PAGE_SIZE;
  let query = supabaseService
    .from("email_messages")
    .select("id, direction, from_email, from_name, to_email, subject, template_key, automation_key, sent_by, status, error, is_test, is_auto_reply, is_marketing, opened_at, clicked_at, delivered_at, sent_at, created_at, order_id, conversation_id, admin_id, attachments")
    .order("created_at", { ascending: false })
    .range(offset, offset + PAGE_SIZE);
  const q = normalizeSearch(f.q ?? "").trim();
  if (q.length >= 2) query = query.ilike("search_text", `%${likeSafe(q)}%`);
  if (f.status) query = query.eq("status", f.status);
  if (f.direction) query = query.eq("direction", f.direction);
  if (f.automation) query = query.eq("automation_key", f.automation);
  if (f.orderId) query = query.eq("order_id", f.orderId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as MessageRow[];
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

export async function getMessage(id: string): Promise<(MessageRow & { message_id_header: string | null; job_id: string | null; provider_id: string | null; customer_id: string | null }) | null> {
  const { data } = await supabaseService.from("email_messages").select(`${MSG_COLS}, message_id_header, job_id, provider_id, customer_id`).eq("id", id).maybeSingle();
  return (data as any) ?? null;
}

export async function listPendingDrafts(page: number) {
  const offset = (page - 1) * PAGE_SIZE;
  const { data } = await supabaseService
    .from("ai_reply_drafts")
    .select("*, email_conversations!inner(id, customer_email, customer_name, subject, order_id, identity_verified, priority)")
    .eq("status", "pending_approval")
    .order("created_at", { ascending: true })
    .range(offset, offset + PAGE_SIZE);
  const rows = (data ?? []) as any[];
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

export async function latestInboundFor(conversationIds: string[]): Promise<Map<string, { text: string; subject: string; created_at: string }>> {
  if (!conversationIds.length) return new Map();
  const { data } = await supabaseService
    .from("email_messages")
    .select("conversation_id, text_body, subject, created_at")
    .in("conversation_id", conversationIds)
    .eq("direction", "inbound")
    .order("created_at", { ascending: false })
    .limit(conversationIds.length * 5);
  const map = new Map<string, { text: string; subject: string; created_at: string }>();
  for (const m of data ?? []) if (m.conversation_id && !map.has(m.conversation_id)) map.set(m.conversation_id, { text: m.text_body ?? "", subject: m.subject, created_at: m.created_at });
  return map;
}

export async function listNotifications(limit = 20) {
  const { data } = await supabaseService.from("email_notifications").select("*").order("created_at", { ascending: false }).limit(limit);
  return data ?? [];
}

export async function listAbandoned(f: { status?: string; page: number }) {
  const offset = (f.page - 1) * PAGE_SIZE;
  let query = supabaseService
    .from("abandoned_checkouts")
    .select("id, email, customer_name, marketing_state, line_items, total, currency, abandoned_at, status, stop_reason, reminder1_sent_at, reminder2_sent_at, recovered_order_id, recovered_revenue, recovered_at, attributed_reminder, last_clicked_at, shopify_store")
    .order("abandoned_at", { ascending: false })
    .range(offset, offset + PAGE_SIZE);
  if (f.status) query = query.eq("status", f.status);
  const { data } = await query;
  const rows = (data ?? []) as any[];
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

/** Recent jobs (scheduled, skipped, failed) for one automation or order. */
export async function listJobs(f: { automation?: string; orderId?: string; limit?: number }) {
  let query = supabaseService
    .from("email_jobs")
    .select("id, automation_key, to_email, status, send_after, attempts, last_error, skip_reason, created_at, processed_at, message_id, order_id")
    .order("created_at", { ascending: false })
    .limit(f.limit ?? 25);
  if (f.automation) query = query.eq("automation_key", f.automation);
  if (f.orderId) query = query.eq("order_id", f.orderId);
  const { data } = await query;
  return data ?? [];
}
