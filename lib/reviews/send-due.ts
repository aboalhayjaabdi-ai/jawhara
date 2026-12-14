import { supabaseService } from "@/lib/supabase/service-client";
import { sendReviewRequestEmail } from "@/lib/email/review-request";
import { buildReviewItemsForOrder } from "@/lib/reviews/review-items";

if (typeof window !== "undefined") {
  throw new Error("lib/reviews/send-due.ts must never be imported into client code");
}

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 100;
const ELIGIBLE_FINANCIAL_STATUSES = ["paid", "partially_refunded"];
/** Never before the order is delivered: checked again daily, given up this long after the order. */
const GIVE_UP_DAYS = 90;
const REVIEW_GAP_DAYS = 21;
const DAY_MS = 86_400_000;

/** Every shipment of the order delivered according to the carrier (or marked delivered). */
async function orderDelivered(orderId: string): Promise<boolean> {
  const { data } = await supabaseService
    .from("fulfillments")
    .select("status, delivered_at, shipment_tracking_state(status), tracking_cache(raw_status)")
    .eq("order_id", orderId);
  const ships = ((data ?? []) as any[]).filter((f) => (f.status ?? "").toUpperCase() !== "CANCELLED");
  const one = (x: any) => (Array.isArray(x) ? x[0] : x);
  return ships.length > 0 && ships.every((f) => f.delivered_at || one(f.shipment_tracking_state)?.status === "Delivered" || one(f.tracking_cache)?.raw_status?.status === "Delivered");
}

export type ReviewRequestRun = { enabled: boolean; due: number; sent: number; skipped: number; failed: number; orders: string[] };

/**
 * Sends every review-request email that is due (review_request_schedule.send_after has passed),
 * one per order, listing each distinct product with its own signed review link (verified purchase).
 * Only runs while store_settings.review_request_emails_enabled is true (admin Reviews page).
 *
 * Each row is claimed ('scheduled' -> 'sending') before sending, so overlapping runs never double-
 * send. A send Resend rejects goes back to 'scheduled' and is retried next run, up to 5 attempts.
 *
 * Testing only (app/api/email-health): `testRecipient` sends every due email there with a [TEST]
 * subject, ignores the on/off setting, and changes nothing in the schedule.
 */
export async function sendDueReviewRequests(options: { now?: Date; testRecipient?: string } = {}): Promise<ReviewRequestRun> {
  const now = options.now ?? new Date();
  const test = options.testRecipient;
  const run: ReviewRequestRun = { enabled: true, due: 0, sent: 0, skipped: 0, failed: 0, orders: [] };

  if (!test) {
    const { data: setting } = await supabaseService.from("store_settings").select("value").eq("key", "review_request_emails_enabled").single();
    if (setting?.value !== true) return { ...run, enabled: false };
  }

  const { data: due, error: dueError } = await supabaseService
    .from("review_request_schedule")
    .select("id, order_id, attempts")
    .eq("status", "scheduled")
    .lte("send_after", now.toISOString())
    .order("send_after")
    .limit(BATCH_SIZE);
  if (dueError) throw new Error(`Could not load due review requests: ${dueError.message}`);
  run.due = due?.length ?? 0;

  const setStatus = async (id: string, fields: Record<string, unknown>) => {
    if (!test) await supabaseService.from("review_request_schedule").update(fields).eq("id", id);
  };

  for (const row of due ?? []) {
    if (!test) {
      const { data: claimed, error: claimError } = await supabaseService
        .from("review_request_schedule")
        .update({ status: "sending" })
        .eq("id", row.id)
        .eq("status", "scheduled")
        .select("id")
        .maybeSingle();
      if (claimError) throw new Error(`Could not claim review request ${row.id}: ${claimError.message}`);
      if (!claimed) continue; // another run got it
    }

    try {
      const { data: order } = await supabaseService
        .from("orders")
        .select("order_number, email, financial_status, cancelled_at, is_test_order, created_at, fulfillment_status")
        .eq("id", row.order_id)
        .maybeSingle();

      // Re-checked at send time: a cancellation/refund after shipping still suppresses it.
      if (
        !order ||
        !order.email ||
        order.cancelled_at ||
        order.is_test_order ||
        !ELIGIBLE_FINANCIAL_STATUSES.includes((order.financial_status ?? "").toLowerCase())
      ) {
        await setStatus(row.id, { status: "skipped" });
        run.skipped += 1;
        continue;
      }

      // 30 days after the purchase, but never before the whole order has been delivered.
      if ((order.fulfillment_status ?? "").toLowerCase() !== "fulfilled" || !(await orderDelivered(row.order_id))) {
        const tooOld = now.getTime() - new Date(order.created_at).getTime() > GIVE_UP_DAYS * DAY_MS;
        await setStatus(row.id, tooOld ? { status: "skipped", last_error: "Leveransen bekräftades aldrig i spårningen" } : { status: "scheduled", send_after: new Date(now.getTime() + DAY_MS).toISOString() });
        run.skipped += 1;
        continue;
      }

      // The delivery check (with review links) went out recently: wait, so the customer never gets
      // two review requests within a few days.
      const { data: check } = await supabaseService
        .from("audit_log")
        .select("created_at")
        .eq("action", "email.delivery_check_sent")
        .eq("entity_type", "order")
        .eq("entity_id", row.order_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const checkAt = check?.created_at ? new Date(check.created_at).getTime() : 0;
      if (checkAt && now.getTime() - checkAt < REVIEW_GAP_DAYS * DAY_MS) {
        await setStatus(row.id, { status: "scheduled", send_after: new Date(checkAt + REVIEW_GAP_DAYS * DAY_MS).toISOString() });
        run.skipped += 1;
        continue;
      }

      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://jawhara.se";
      const reviewItems = await buildReviewItemsForOrder(row.order_id, siteUrl);
      if (reviewItems.length === 0) {
        await setStatus(row.id, { status: "skipped" });
        run.skipped += 1;
        continue;
      }

      const sent = await sendReviewRequestEmail({
        to: test ?? order.email,
        subjectPrefix: test ? "[TEST] " : undefined,
        orderNumber: order.order_number,
        items: reviewItems,
        orderId: row.order_id,
      });
      if (!sent.ok) throw new Error(sent.error);

      await setStatus(row.id, { status: "sent", sent_at: new Date().toISOString() });
      run.sent += 1;
      run.orders.push(order.order_number);
    } catch (err) {
      const attempts = row.attempts + 1;
      await setStatus(row.id, {
        status: attempts >= MAX_ATTEMPTS ? "failed" : "scheduled",
        attempts,
        last_error: ((err as Error)?.message ?? "unknown error").slice(0, 500),
      });
      run.failed += 1;
    }
  }
  return run;
}
