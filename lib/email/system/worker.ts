import { supabaseService } from "@/lib/supabase/service-client";
import { getEmailSettings, type EmailSettings } from "./settings";
import { getAutomationState } from "./automation-state";
import { getLiveTemplateContent } from "./template-store";
import { renderTemplate } from "./catalog";
import { deliverEmail, type DeliveryMeta } from "./deliver";
import { notify } from "./notifications";
import { isBlocked } from "./suppressions";
import { HANDLERS } from "@/lib/email/automations";
import type { JobRow, PreparedEmail } from "./types";
import { normalizeSearch } from "./format";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/worker.ts must never be imported into client code");
}

export type WorkerRun = { claimed: number; sent: number; testBlocked: number; skipped: number; retried: number; failed: number; paused: boolean };

const MARKETING_GATED = new Set(["recommendations", "next_purchase_discount", "winback", "welcome", "campaign"]);

async function finish(jobId: string, patch: Record<string, unknown>) {
  await supabaseService
    .from("email_jobs")
    .update({ ...patch, locked_until: null, updated_at: new Date().toISOString(), processed_at: new Date().toISOString() })
    .eq("id", jobId);
}

function backoffMinutes(attempt: number): number {
  return Math.min(6 * 60, 5 * 2 ** Math.max(0, attempt - 1));
}

async function retryOrFail(job: JobRow, error: string, run: WorkerRun) {
  if (job.attempts < job.max_attempts) {
    run.retried += 1;
    await supabaseService
      .from("email_jobs")
      .update({ status: "pending", last_error: error, locked_until: null, send_after: new Date(Date.now() + backoffMinutes(job.attempts) * 60_000).toISOString(), updated_at: new Date().toISOString() })
      .eq("id", job.id);
  } else {
    run.failed += 1;
    await finish(job.id, { status: "failed", last_error: error });
    await notify({ kind: "send_failed", title: "Automatiskt mejl misslyckades", body: `${job.automation_key} till ${job.to_email ?? "okänd"}: ${error}`, link: "/admin/email/historik?status=failed", dedupeKey: `job_failed:${job.id}` });
  }
}

/** Logs what a test-mode run would have sent, so it can be reviewed in E-post → Historik. */
async function logTestBlocked(job: JobRow, prepared: PreparedEmail, subject: string, html: string, text: string, reason: string): Promise<string | null> {
  const { data } = await supabaseService
    .from("email_messages")
    .insert({
      direction: "outbound",
      order_id: prepared.orderId ?? job.order_id,
      customer_id: prepared.customerId ?? null,
      to_email: prepared.to.toLowerCase(),
      subject,
      html,
      text_body: text,
      template_key: prepared.templateKey,
      automation_key: job.automation_key,
      job_id: job.id,
      sent_by: "automation",
      status: "test_blocked",
      error: reason,
      is_test: true,
      is_marketing: prepared.kind === "marketing",
      search_text: normalizeSearch(`${prepared.to} ${subject}`),
    })
    .select("id")
    .single();
  return data?.id ?? null;
}

async function processRaw(job: JobRow, run: WorkerRun) {
  const p = job.payload;
  const res = await deliverEmail({
    to: job.to_email ?? "",
    subject: p.subject,
    html: p.html,
    text: p.text,
    replyTo: p.replyTo,
    idempotencyKey: p.providerIdempotencyKey ?? null,
    meta: { ...(p.meta as DeliveryMeta), jobId: job.id },
  });
  if (res.ok) {
    run.sent += 1;
    await finish(job.id, { status: "sent", message_id: res.messageId });
  } else if ("blocked" in res && res.blocked) {
    run.skipped += 1;
    await finish(job.id, { status: "skipped", skip_reason: res.error, message_id: res.messageId });
  } else if (/^invalid_idempotent_request/.test(res.error)) {
    run.sent += 1;
    await finish(job.id, { status: "sent", last_error: "Redan skickat tidigare" });
  } else {
    await retryOrFail(job, res.error, run);
  }
}

async function processJob(job: JobRow, settings: EmailSettings, run: WorkerRun) {
  if (job.payload?.raw) return processRaw(job, run);

  const state = await getAutomationState(job.automation_key);
  const handler = HANDLERS[job.automation_key];
  if (!state || !handler) {
    run.skipped += 1;
    return finish(job.id, { status: "skipped", skip_reason: "Okänd automation" });
  }
  if (!state.enabled && !job.payload?.manual) {
    run.skipped += 1;
    return finish(job.id, { status: "skipped", skip_reason: "Automationen är avstängd" });
  }
  if (MARKETING_GATED.has(job.automation_key) && !settings.marketingEnabled) {
    run.skipped += 1;
    return finish(job.id, { status: "skipped", skip_reason: "Marknadsföring är avstängd i inställningarna" });
  }

  let prepared;
  try {
    prepared = await handler.prepare(job, { settings, state, now: new Date() });
  } catch (err) {
    return retryOrFail(job, `Förberedelse misslyckades: ${(err as Error).message}`, run);
  }
  if ("skip" in prepared) {
    run.skipped += 1;
    return finish(job.id, { status: "skipped", skip_reason: prepared.skip });
  }

  const marketing = prepared.kind === "marketing";
  const blocked = await isBlocked(prepared.to, marketing);
  if (blocked) {
    run.skipped += 1;
    return finish(job.id, { status: "skipped", skip_reason: blocked });
  }

  const { def, content } = await getLiveTemplateContent(prepared.templateKey);
  const manual = !!job.payload?.manual;
  // Test mode holds every new automation; manual sends from admin (an admin pressed "Skicka")
  // are not automations and go out normally.
  const holdForTest = settings.testMode && state.def.handledBy === "jawhara" && !manual;
  const rendered = renderTemplate(def, { ...content, ...(prepared.contentOverride ?? {}) }, prepared.data, {
    unsubscribeUrl: prepared.unsubscribeUrl,
    marketingReason: prepared.marketingReason,
    testBanner: holdForTest ? "TESTLÄGE – det här mejlet skickades inte till kunden" : null,
  });
  if (rendered.error) {
    run.failed += 1;
    await finish(job.id, { status: "failed", last_error: `Mallen kunde inte renderas: ${rendered.error}` });
    await notify({ kind: "send_failed", title: "Mejl stoppades: trasigt innehåll", body: `${job.automation_key}: ${rendered.error}`, link: `/admin/email/automatiseringar/${job.automation_key}`, dedupeKey: `render_failed:${job.id}` });
    return;
  }

  if (holdForTest) {
    let messageId: string | null = null;
    if (settings.divertToTest && settings.testRecipients.length) {
      for (const recipient of settings.testRecipients) {
        const res = await deliverEmail({
          to: recipient,
          subject: `[TEST] ${rendered.subject}`,
          html: rendered.html,
          text: rendered.text,
          kind: prepared.kind,
          meta: { sentBy: "test", automationKey: job.automation_key, templateKey: prepared.templateKey, orderId: prepared.orderId ?? job.order_id, jobId: job.id, isTest: true },
        });
        messageId = messageId ?? res.messageId;
      }
    } else {
      messageId = await logTestBlocked(job, prepared, rendered.subject, rendered.html, rendered.text, "Testläge: inte skickat till kunden");
    }
    run.testBlocked += 1;
    await finish(job.id, { status: "test_blocked", message_id: messageId, skip_reason: settings.divertToTest ? `Omdirigerat till ${settings.testRecipients.join(", ")}` : "Testläge" });
    if (prepared.after) await prepared.after({ mode: "test_blocked", messageId }).catch((e) => console.error("after() failed", e));
    return;
  }

  const res = await deliverEmail({
    to: prepared.to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    kind: prepared.kind,
    unsubscribeUrl: prepared.unsubscribeUrl,
    idempotencyKey: `job/${job.idempotency_key}`,
    meta: {
      sentBy: manual ? "manual" : "automation",
      adminId: manual ? job.created_by : null,
      automationKey: job.automation_key,
      templateKey: prepared.templateKey,
      orderId: prepared.orderId ?? job.order_id,
      customerId: prepared.customerId ?? null,
      conversationId: prepared.conversationId ?? null,
      jobId: job.id,
      isMarketing: marketing,
    },
  });
  if (res.ok) {
    run.sent += 1;
    await finish(job.id, { status: "sent", message_id: res.messageId, last_error: null });
    if (prepared.after) await prepared.after({ mode: "sent", messageId: res.messageId }).catch((e) => console.error("after() failed", e));
  } else if ("blocked" in res && res.blocked) {
    run.skipped += 1;
    await finish(job.id, { status: "skipped", skip_reason: res.error, message_id: res.messageId });
  } else if (/^invalid_idempotent_request/.test(res.error)) {
    run.sent += 1;
    await finish(job.id, { status: "sent", last_error: "Redan skickat tidigare (idempotent)" });
  } else {
    await retryOrFail(job, res.error, run);
  }
}

/**
 * Sends due e-mails from the queue. Safe to run concurrently (jobs are claimed with SKIP LOCKED and
 * a lease). Stops after `budgetMs` so a cron invocation never times out mid-send.
 */
export async function processDueJobs(opts: { limit?: number; budgetMs?: number } = {}): Promise<WorkerRun> {
  const run: WorkerRun = { claimed: 0, sent: 0, testBlocked: 0, skipped: 0, retried: 0, failed: 0, paused: false };
  const settings = await getEmailSettings({ fresh: true });
  if (settings.automationsPaused) {
    run.paused = true;
    return run;
  }
  const started = Date.now();
  const budget = opts.budgetMs ?? 45_000;
  const limit = opts.limit ?? 40;
  while (Date.now() - started < budget) {
    const { data, error } = await supabaseService.rpc("email_claim_jobs", { p_limit: Math.min(10, limit - run.claimed), p_lease_seconds: 180 });
    if (error) {
      console.error("email_claim_jobs failed", error.message);
      break;
    }
    const jobs = (data ?? []) as JobRow[];
    if (!jobs.length) break;
    run.claimed += jobs.length;
    for (const job of jobs) {
      try {
        await processJob(job, settings, run);
      } catch (err) {
        await retryOrFail(job, (err as Error).message ?? String(err), run);
      }
    }
    if (run.claimed >= limit) break;
  }
  return run;
}

/** Runs one job right away (manual sends from admin, "skicka om"). */
export async function processJobNow(jobId: string): Promise<WorkerRun> {
  const run: WorkerRun = { claimed: 0, sent: 0, testBlocked: 0, skipped: 0, retried: 0, failed: 0, paused: false };
  const settings = await getEmailSettings({ fresh: true });
  const { data } = await supabaseService
    .from("email_jobs")
    .update({ status: "processing", attempts: 1, locked_until: new Date(Date.now() + 120_000).toISOString(), updated_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  if (!data) return run;
  run.claimed = 1;
  await processJob(data as JobRow, settings, run);
  return run;
}
