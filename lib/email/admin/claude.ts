import { supabaseService } from "@/lib/supabase/service-client";

if (typeof window !== "undefined") {
  throw new Error("lib/email/admin/claude.ts must never be imported into client code");
}

export type ClaudeRun = {
  id: string;
  started_at: string;
  heartbeat_at: string;
  finished_at: string | null;
  status: string;
  threads_checked: number;
  replied: number;
  drafted: number;
  skipped: number;
  failed: number;
  unanswered_remaining: number | null;
  stop_reason: string | null;
  notes: string | null;
  errors: Array<{ at: string; error: string }>;
};

export type ClaudeDraftRow = {
  id: string;
  conversation_id: string;
  status: string;
  category: string | null;
  sentiment: string | null;
  internal_summary: string | null;
  owner_action: string | null;
  approval_reasons: string[];
  created_at: string;
  decided_at: string | null;
  email_conversations: { customer_email: string; customer_name: string | null; subject: string } | null;
};

export type ClaudeOverview =
  | { ready: false; error: string }
  | {
      ready: true;
      runs: ClaudeRun[];
      lastWorkRun: ClaudeRun | null;
      lastFinished: ClaudeRun | null;
      running: ClaudeRun | null;
      runs24h: number;
      autoSent7d: number;
      approvedSent7d: number;
      waiting: number;
      approvedQueued: number;
      failed7d: number;
      needsReplyInAdmin: number;
      recent: ClaudeDraftRow[];
      problems: ClaudeDraftRow[];
    };

/** Everything the Claude page shows. Only stored facts: nothing is estimated or invented. */
export async function claudeOverview(): Promise<ClaudeOverview> {
  const since7d = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const since24h = new Date(Date.now() - 86_400_000).toISOString();
  const { data: runs, error } = await supabaseService.from("claude_runs").select("*").order("started_at", { ascending: false }).limit(40);
  if (error) return { ready: false, error: error.message };
  const list = (runs ?? []) as ClaudeRun[];
  const draftCols = "id, conversation_id, status, category, sentiment, internal_summary, owner_action, approval_reasons, created_at, decided_at, email_conversations(customer_email, customer_name, subject)";
  const [auto, approved, waiting, queued, failed, needsReply, recent, problems, runs24h] = await Promise.all([
    supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).eq("channel", "gmail").eq("status", "auto_sent").gte("decided_at", since7d),
    supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).eq("channel", "gmail").eq("status", "sent").gte("decided_at", since7d),
    supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).eq("channel", "gmail").eq("status", "pending_approval"),
    supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).eq("channel", "gmail").eq("status", "approved"),
    supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).eq("channel", "gmail").eq("status", "failed").gte("created_at", since7d),
    supabaseService.from("email_conversations").select("id", { count: "exact", head: true }).eq("needs_reply", true).neq("status", "closed").is("archived_at", null),
    supabaseService.from("ai_reply_drafts").select(draftCols).eq("channel", "gmail").neq("status", "superseded").order("created_at", { ascending: false }).limit(30),
    supabaseService.from("ai_reply_drafts").select(draftCols).eq("channel", "gmail").eq("status", "failed").gte("created_at", since7d).order("created_at", { ascending: false }).limit(20),
    supabaseService.from("claude_runs").select("id", { count: "exact", head: true }).gte("started_at", since24h).not("status", "in", "(paused,locked)"),
  ]);
  const work = list.filter((r) => !["paused", "locked"].includes(r.status));
  return {
    ready: true,
    runs: list,
    lastWorkRun: work[0] ?? null,
    lastFinished: work.find((r) => r.finished_at && ["completed", "partial"].includes(r.status)) ?? null,
    running: list.find((r) => r.status === "running") ?? null,
    runs24h: runs24h.count ?? 0,
    autoSent7d: auto.count ?? 0,
    approvedSent7d: approved.count ?? 0,
    waiting: waiting.count ?? 0,
    approvedQueued: queued.count ?? 0,
    failed7d: failed.count ?? 0,
    needsReplyInAdmin: needsReply.count ?? 0,
    recent: (recent.data ?? []) as unknown as ClaudeDraftRow[],
    problems: (problems.data ?? []) as unknown as ClaudeDraftRow[],
  };
}
