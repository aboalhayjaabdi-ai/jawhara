import { supabaseService } from "@/lib/supabase/service-client";
import { enqueueEmail } from "@/lib/email/system/outbox";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { deliveryTiming, orderCategory, type DeliveryTiming } from "@/lib/email/system/delivery-stats";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/scheduler.ts must never be imported into client code");
}

const DAY = 86_400_000;
/** How far back a time-based trigger is still honoured (a cron run that was skipped catches up,
 * but old orders are never e-mailed out of the blue when an automation is switched on). */
const CATCH_UP_MS = 3 * DAY;

export type ScheduleRun = Record<string, number>;

async function windowFor(key: string): Promise<{ from: string; to: string } | null> {
  const state = await getAutomationState(key);
  if (!state?.enabled) return null;
  const delay = (state.delayMinutes ?? 0) * 60_000;
  const end = Date.now() - delay;
  // Never earlier than when the automation was switched on (its settings row was last saved).
  const switchedOn = state.updatedAt ? new Date(state.updatedAt).getTime() - delay : 0;
  const start = Math.max(end - CATCH_UP_MS, state.def.handledBy === "jawhara" && !state.def.defaultEnabled ? switchedOn : 0);
  if (start >= end) return null;
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

async function ordersCreatedIn(w: { from: string; to: string }, opts: { unshipped?: boolean } = {}) {
  const { data } = await supabaseService
    .from("orders")
    .select("id, email, created_at, financial_status, is_test_order, fulfillments(id)")
    .gte("created_at", w.from)
    .lte("created_at", w.to)
    .is("cancelled_at", null)
    .not("email", "is", null)
    .limit(500);
  return ((data ?? []) as any[]).filter(
    (o) => !o.is_test_order && ["paid", "partially_refunded"].includes((o.financial_status ?? "").toLowerCase()) && (!opts.unshipped || !(o.fulfillments ?? []).length)
  );
}

/**
 * Finds orders/shipments/cases whose time-based trigger is due and queues their e-mail. Every job
 * has an idempotency key, so running this as often as you like never queues anything twice; the
 * worker re-checks all conditions right before sending.
 */
export async function scheduleTimeBased(): Promise<ScheduleRun> {
  const run: ScheduleRun = {};
  const add = (k: string, created: boolean) => {
    if (created) run[k] = (run[k] ?? 0) + 1;
  };

  // Order confirmation (only if the admin switched Jawhara's version on): new paid orders.
  {
    const state = await getAutomationState("order_confirmation");
    if (state?.enabled) {
      const from = new Date(Math.max(Date.now() - 2 * 3_600_000, state.updatedAt ? new Date(state.updatedAt).getTime() : 0)).toISOString();
      for (const o of await ordersCreatedIn({ from, to: new Date().toISOString() })) {
        add("order_confirmation", (await enqueueEmail({ automationKey: "order_confirmation", idempotencyKey: `order_confirmation:${o.id}`, orderId: o.id, to: o.email })).created);
      }
    }
  }

  // Not shipped yet: "behandlas" after the typical handling time, "tar längre tid" once slower
  // than 9 of 10 orders -- both from the delivery statistics for the order's category, unless the
  // admin has set a fixed delay on the automation.
  for (const [key, pick] of [["order_processing", (t: DeliveryTiming) => t.processingAfterDays], ["order_delayed", (t: DeliveryTiming) => t.delayedAfterDays]] as const) {
    const state = await getAutomationState(key);
    if (!state?.enabled) continue;
    if (state.customDelay) {
      const w = await windowFor(key);
      if (!w) continue;
      for (const o of await ordersCreatedIn(w, { unshipped: true })) {
        add(key, (await enqueueEmail({ automationKey: key, idempotencyKey: `${key}:${o.id}`, orderId: o.id, to: o.email })).created);
      }
      continue;
    }
    const switchedOn = state.def.handledBy === "jawhara" && !state.def.defaultEnabled && state.updatedAt ? new Date(state.updatedAt).getTime() : 0;
    const now = Date.now();
    const timings = new Map<string, DeliveryTiming>();
    for (const o of await ordersCreatedIn({ from: new Date(now - 60 * DAY).toISOString(), to: new Date(now - DAY).toISOString() }, { unshipped: true })) {
      const category = await orderCategory(o.id);
      if (!timings.has(category)) timings.set(category, await deliveryTiming(category));
      const due = new Date(o.created_at).getTime() + pick(timings.get(category)!) * DAY;
      if (now < due || now - due > CATCH_UP_MS || due < switchedOn) continue;
      add(key, (await enqueueEmail({ automationKey: key, idempotencyKey: `${key}:${o.id}`, orderId: o.id, to: o.email })).created);
    }
  }

  for (const key of ["first_purchase", "next_purchase_discount", "winback"]) {
    const w = await windowFor(key);
    if (!w) continue;
    for (const o of await ordersCreatedIn(w)) {
      add(key, (await enqueueEmail({ automationKey: key, idempotencyKey: `${key}:${o.id}`, orderId: o.id, to: o.email })).created);
    }
  }

  // Welcome: a customer who has just given marketing consent (newsletter, checkout or admin).
  // The handler re-checks consent and suppressions before sending.
  {
    const w = await windowFor("welcome");
    if (w) {
      // Consent given now (admin, import, unsubscribe page) or a new customer synced with consent.
      const base = () => supabaseService.from("customers").select("id, email, first_name, last_name").eq("accepts_marketing", true).is("anonymized_at", null).not("email", "is", null);
      const [byConsent, byCreated] = await Promise.all([
        base().gte("marketing_consent_updated_at", w.from).lte("marketing_consent_updated_at", w.to).limit(500),
        base().gte("created_at", w.from).lte("created_at", w.to).limit(500),
      ]);
      const seen = new Set<string>();
      for (const c of [...((byConsent.data ?? []) as any[]), ...((byCreated.data ?? []) as any[])]) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        const name = [c.first_name, c.last_name].filter(Boolean).join(" ");
        add("welcome", (await enqueueEmail({ automationKey: "welcome", idempotencyKey: `welcome:${c.id}`, to: c.email, payload: { email: c.email, name } })).created);
      }
    }
  }

  for (const key of ["post_delivery_followup", "recommendations"]) {
    const w = await windowFor(key);
    if (!w) continue;
    const { data } = await supabaseService.from("shipment_tracking_state").select("order_id, delivered_at").gte("delivered_at", w.from).lte("delivered_at", w.to).limit(500);
    const orderIds = [...new Set(((data ?? []) as any[]).map((r) => r.order_id).filter(Boolean))];
    for (const orderId of orderIds) {
      add(key, (await enqueueEmail({ automationKey: key, idempotencyKey: `${key}:${orderId}`, orderId })).created);
    }
  }

  {
    const w = await windowFor("return_reminder");
    if (w) {
      const { data } = await supabaseService
        .from("support_cases")
        .select("id, order_id, customer_email")
        .eq("kind", "return")
        .in("status", ["approved", "instructions_sent"])
        .gte("instructions_sent_at", w.from)
        .lte("instructions_sent_at", w.to)
        .limit(200);
      for (const c of (data ?? []) as any[]) {
        add("return_reminder", (await enqueueEmail({ automationKey: "return_reminder", idempotencyKey: `return_reminder:${c.id}`, orderId: c.order_id, to: c.customer_email, payload: { caseId: c.id } })).created);
      }
    }
  }
  return run;
}
