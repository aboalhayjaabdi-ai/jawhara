import { supabaseService } from "@/lib/supabase/service-client";
import { sendEmail } from "./send";
import { deliveryCheckTemplate, type EmailTemplateContent } from "./templates";
import { buildTrackingLinkUrl } from "@/lib/tracking/token";
import { buildReviewItemsForOrder } from "@/lib/reviews/review-items";
import { deliveryTiming, orderCategory, type DeliveryTiming } from "@/lib/email/system/delivery-stats";
import { getEmailSettings } from "@/lib/email/system/settings";
import { getAutomationState } from "@/lib/email/system/automation-state";

if (typeof window !== "undefined") {
  throw new Error("lib/email/delivery-check.ts must never be imported into client code");
}

/** Copy for the "Har du fått ditt paket?" email (lib/email/templates.ts deliveryCheckTemplate). */
export const DELIVERY_CHECK_DEFAULT_CONTENT: EmailTemplateContent = {
  subject: "Har du fått ditt paket? — order {{orderNumber}}",
  heading: "Hur gick det med din beställning?",
  introHtml:
    '<p style="font-size: 14px; line-height: 1.6;">Hej {{firstName}}!</p><p style="font-size: 14px; line-height: 1.6;">Tack för att du handlade hos Jawhara! Vi vill gärna höra hur det gick med din beställning {{orderNumber}}.</p>',
  outroHtml:
    '<p style="font-size: 13px; line-height: 1.6; color: #666;">Om något inte är som det ska, oavsett vad, hör av dig till oss först – vi löser det alltid tillsammans med dig.</p>',
};

/** Pre-filled email to support with the order number in the subject. */
export function deliveryCheckContactUrl(orderNumber: string): string {
  return `mailto:support@jawhara.se?subject=${encodeURIComponent(`Mitt paket – order ${orderNumber}`)}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Sent when 9 of 10 orders of the same category have been delivered (delivery statistics,
 * recomputed daily), counted from the order date -- and only if tracking does not already show the
 * order as delivered or late (the customer gets those e-mails instead). */
/** ...and only considered for this long after that, so a scheduler that skipped a day still sends
 * it, but orders from weeks back are never emailed out of the blue. */
const DELIVERY_CHECK_WINDOW_DAYS = 7;
/** Only orders placed from 1 November 2026 (Swedish time) get this email. */
const ORDERS_FROM = "2026-11-01T00:00:00+01:00";
// Never unpaid (pending/voided) or fully refunded orders; cancelled and test orders are skipped too.
const ELIGIBLE_FINANCIAL_STATUSES = ["paid", "partially_refunded"];
/** One audit_log row per order (no actor: sent by the system) -- the activity-log record and the
 * "already sent" marker in one, so the feature needs no schema change. */
const SENT_ACTION = "email.delivery_check_sent";
const SUPPORT_EMAIL = "support@jawhara.se";

type DueOrder = {
  id: string;
  created_at: string;
  fulfillments: Array<{ id: string; status: string | null; delivered_at: string | null; shipment_tracking_state: { status: string | null; stalled_alerted_at: string | null } | { status: string | null; stalled_alerted_at: string | null }[] | null }> | null;
  email: string | null;
  shipping_address_id: string | null;
  order_number: string;
  cancelled_at: string | null;
  is_test_order: boolean | null;
  financial_status: string | null;
};

/** The first name on the order's shipping address, capitalised ("sara" -> "Sara"), or null. */
async function orderFirstName(shippingAddressId: string | null): Promise<string | null> {
  if (!shippingAddressId) return null;
  const { data } = await supabaseService.from("addresses").select("first_name").eq("id", shippingAddressId).maybeSingle();
  const first = (data?.first_name ?? "").trim().split(/\s+/)[0];
  if (!first) return null;
  return first.charAt(0).toLocaleUpperCase("sv-SE") + first.slice(1).toLocaleLowerCase("sv-SE");
}

export type DeliveryCheckRun = { due: number; sent: number; skipped: number; failed: number; orders: string[] };

/**
 * Sends "Har du fått ditt paket?" once per order, 25 days after the order was placed, to every
 * eligible order placed from 1 November 2026 (whether or not it has shipped yet). Each order is marked in audit_log before its email is sent and the
 * mark is removed if Resend rejects it, so it goes out exactly once. Replies go to support.
 *
 * Testing only (app/api/email-health): `testRecipient` sends every due email there with a [TEST]
 * subject and records nothing.
 */
export async function sendDueDeliveryChecks(now: Date = new Date(), options: { testRecipient?: string } = {}): Promise<DeliveryCheckRun> {
  const dueBefore = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  const notOlderThan = new Date(now.getTime() - 70 * DAY_MS).toISOString();
  // Only skip delivered orders when the "delivered" e-mail actually reaches customers.
  const [settings, deliveredState, stalledState] = await Promise.all([getEmailSettings(), getAutomationState("delivered"), getAutomationState("tracking_stalled")]);
  const deliveredMailLive = !settings.testMode && !!deliveredState?.enabled;
  const lateMailLive = !settings.testMode && !!stalledState?.enabled && settings.delivery.stalledCustomerEmail;
  const timings = new Map<string, DeliveryTiming>();

  const { data, error } = await supabaseService
    .from("orders")
    .select("id, email, order_number, created_at, cancelled_at, is_test_order, financial_status, shipping_address_id, fulfillments(id, status, delivered_at, shipment_tracking_state(status, stalled_alerted_at))")
    .gte("created_at", ORDERS_FROM)
    .lte("created_at", dueBefore)
    .gte("created_at", notOlderThan);
  if (error) throw new Error(`Could not load due delivery checks: ${error.message}`);

  const byOrder = new Map<string, DueOrder>();
  for (const order of (data ?? []) as DueOrder[]) byOrder.set(order.id, order);

  const alreadySent = new Set<string>();
  const orderIds = [...byOrder.keys()];
  for (let i = 0; i < orderIds.length; i += 200) {
    const { data: logged } = await supabaseService
      .from("audit_log")
      .select("entity_id")
      .eq("action", SENT_ACTION)
      .eq("entity_type", "order")
      .in("entity_id", orderIds.slice(i, i + 200));
    for (const l of logged ?? []) if (l.entity_id) alreadySent.add(l.entity_id);
  }

  const test = options.testRecipient;
  const run: DeliveryCheckRun = { due: 0, sent: 0, skipped: 0, failed: 0, orders: [] };
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://jawhara.se";

  for (const [orderId, order] of byOrder) {
    if (alreadySent.has(orderId)) continue;
    const category = await orderCategory(orderId);
    if (!timings.has(category)) timings.set(category, await deliveryTiming(category));
    const after = timings.get(category)!.deliveryCheckAfterDays;
    const age = now.getTime() - new Date(order.created_at).getTime();
    if (age < after * DAY_MS || age >= (after + DELIVERY_CHECK_WINDOW_DAYS) * DAY_MS) continue;
    const ships = (order.fulfillments ?? []).filter((f) => (f.status ?? "").toUpperCase() !== "CANCELLED");
    const st = (f: (typeof ships)[number]) => (Array.isArray(f.shipment_tracking_state) ? f.shipment_tracking_state[0] : f.shipment_tracking_state);
    const deliveredByTracking = ships.length > 0 && ships.every((f) => f.delivered_at || st(f)?.status === "Delivered");
    if (deliveredMailLive && deliveredByTracking) continue;
    // Already told that the delivery is late, with the latest tracking: no second e-mail about it.
    if (lateMailLive && ships.some((f) => st(f)?.stalled_alerted_at)) continue;
    run.due += 1;
    if (
      !order.email ||
      order.cancelled_at ||
      order.is_test_order ||
      !ELIGIBLE_FINANCIAL_STATUSES.includes((order.financial_status ?? "").toLowerCase())
    ) {
      run.skipped += 1;
      continue;
    }

    // Recorded before sending, so an overlapping run never sends it twice; removed again if the
    // send fails, so the next run retries it.
    const { data: marks, error: markError } = test
      ? { data: [] as { id: string }[], error: null }
      : await supabaseService
          .from("audit_log")
          .insert({ actor_id: null, action: SENT_ACTION, entity_type: "order", entity_id: orderId, detail: { orderNumber: order.order_number } })
          .select("id");
    if (markError) {
      run.failed += 1;
      continue;
    }

    const { subject, html } = deliveryCheckTemplate(DELIVERY_CHECK_DEFAULT_CONTENT, {
      orderNumber: order.order_number,
      firstName: await orderFirstName(order.shipping_address_id),
      contactUrl: deliveryCheckContactUrl(order.order_number),
      trackingPageUrl: buildTrackingLinkUrl(orderId, siteUrl),
      reviewItems: await buildReviewItemsForOrder(orderId, siteUrl),
    });
    const sent = await sendEmail(
      test
        ? { to: test, subject: `[TEST] ${subject}`, html, replyTo: SUPPORT_EMAIL }
        : { to: order.email, subject, html, replyTo: SUPPORT_EMAIL },
      { meta: { automationKey: "delivery_check", orderId, isTest: !!test } }
    );
    run.orders.push(order.order_number);
    if (sent.ok) {
      run.sent += 1;
    } else {
      run.failed += 1;
      if (!test) await supabaseService.from("audit_log").delete().in("id", (marks ?? []).map((m) => m.id));
    }
  }
  return run;
}
