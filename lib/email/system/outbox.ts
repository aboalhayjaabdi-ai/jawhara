import { supabaseService } from "@/lib/supabase/service-client";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/outbox.ts must never be imported into client code");
}

export type EnqueueInput = {
  automationKey: string;
  /** Unique per logical e-mail (e.g. "delivered:<fulfillmentId>"). A second enqueue is a no-op. */
  idempotencyKey: string;
  to?: string | null;
  orderId?: string | null;
  payload?: Record<string, unknown>;
  sendAfter?: Date | string | null;
  createdBy?: string | null;
};

/**
 * Puts an e-mail in the queue. Idempotent: the unique idempotency key means an event processed
 * twice (webhook retry, overlapping cron runs) never queues a second e-mail. Returns whether a new
 * job was created.
 */
export async function enqueueEmail(input: EnqueueInput): Promise<{ created: boolean; id: string | null; error?: string }> {
  const sendAfter = input.sendAfter ? new Date(input.sendAfter).toISOString() : new Date().toISOString();
  const { data, error } = await supabaseService
    .from("email_jobs")
    .upsert(
      {
        automation_key: input.automationKey,
        idempotency_key: input.idempotencyKey.slice(0, 300),
        to_email: input.to ?? null,
        order_id: input.orderId ?? null,
        payload: input.payload ?? {},
        send_after: sendAfter,
        created_by: input.createdBy ?? null,
      },
      { onConflict: "idempotency_key", ignoreDuplicates: true }
    )
    .select("id");
  if (error) {
    console.error("enqueueEmail failed", input.automationKey, error.message);
    return { created: false, id: null, error: error.message };
  }
  const id = data?.[0]?.id ?? null;
  return { created: !!id, id };
}

/** Cancels pending jobs (e.g. a purchase stops abandoned-cart reminders). */
export async function cancelJobs(filter: { automationKeys: string[]; orderId?: string; toEmail?: string; idempotencyPrefix?: string }, reason: string): Promise<number> {
  let q = supabaseService
    .from("email_jobs")
    .update({ status: "cancelled", skip_reason: reason, updated_at: new Date().toISOString() })
    .eq("status", "pending")
    .in("automation_key", filter.automationKeys);
  if (filter.orderId) q = q.eq("order_id", filter.orderId);
  if (filter.toEmail) q = q.ilike("to_email", filter.toEmail);
  if (filter.idempotencyPrefix) q = q.like("idempotency_key", `${filter.idempotencyPrefix}%`);
  const { data } = await q.select("id");
  return data?.length ?? 0;
}

/** Whether a job with this key exists (in any state). */
export async function jobExists(idempotencyKey: string): Promise<boolean> {
  const { data } = await supabaseService.from("email_jobs").select("id").eq("idempotency_key", idempotencyKey).limit(1);
  return (data ?? []).length > 0;
}
