import { supabaseService } from "@/lib/supabase/service-client";
import { refreshTrackingCache } from "@/lib/tracking/seventeentrack";
import { loadCarrierCodesByName, normalizeCarrierName } from "@/lib/tracking/lookup";
import { enqueueEmail } from "@/lib/email/system/outbox";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { getEmailSettings } from "@/lib/email/system/settings";
import { notify } from "@/lib/email/system/notifications";
import { displayOrderNumber } from "@/lib/email/system/order-context";
import { normalizeSearch } from "@/lib/email/system/format";
import { swedishEventText, swedishLocation } from "@/lib/tracking/swedish-text";
import { deliveryTiming, orderCategory, type DeliveryTiming } from "@/lib/email/system/delivery-stats";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/tracking-poll.ts must never be imported into client code");
}

export type TrackingPollRun = { checked: number; changed: number; enqueued: number; alerts: number; errors: number };

/** Our status from 17TRACK's main status + the latest event's sub status. */
export function classifyTracking(mainStatus: string | null | undefined, latestSub: string | null | undefined): string {
  const main = (mainStatus ?? "").trim();
  const sub = (latestSub ?? "").trim();
  if (main === "Delivered" || sub.startsWith("Delivered")) return "Delivered";
  if (sub.startsWith("Exception_Return") || /^Exception_Returning|Exception_Returned/.test(sub)) return "ReturnedToSender";
  if (main === "AvailableForPickup" || sub.startsWith("AvailableForPickup")) return "AvailableForPickup";
  if (main === "OutForDelivery" || sub.startsWith("OutForDelivery")) return "OutForDelivery";
  if (main === "DeliveryFailure" || sub.startsWith("DeliveryFailure")) return "DeliveryFailure";
  if (main === "Exception") return "Exception";
  if (main === "InfoReceived" || main === "NotFound" || main === "Expired") return main;
  return main || "InTransit";
}

const DAY = 86_400_000;

async function enqueueIfEnabled(key: string, idempotencyKey: string, orderId: string, to: string | null, payload: Record<string, unknown>, sendAfter?: Date): Promise<boolean> {
  const state = await getAutomationState(key);
  if (!state?.enabled) return false;
  const res = await enqueueEmail({ automationKey: key, idempotencyKey, orderId, to, payload, sendAfter: sendAfter ?? null });
  return res.created;
}

/**
 * Re-reads carrier status for shipments in transit (17TRACK gettrackinfo, a free re-read) and turns
 * status changes into delivery e-mails. The first observation of a shipment only records its state
 * -- never an e-mail -- so switching this on never e-mails customers about old parcels.
 */
/**
 * Fetches fresh carrier data (17TRACK) for shipments not checked recently and fires the delivery
 * automations on status changes. orderId limits it to one order (used right before Claude answers a
 * customer); maxAgeMinutes overrides the "check every N hours" setting.
 */
export async function pollShipments(opts: { limit?: number; budgetMs?: number; orderId?: string; maxAgeMinutes?: number } = {}): Promise<TrackingPollRun> {
  const run: TrackingPollRun = { checked: 0, changed: 0, enqueued: 0, alerts: 0, errors: 0 };
  if (!process.env.SEVENTEENTRACK_API_KEY) return run;
  const settings = await getEmailSettings();
  const d = settings.delivery;
  const started = Date.now();
  const sinceShipped = new Date(Date.now() - d.pollMaxDays * DAY).toISOString();
  const staleBefore = Date.now() - (opts.maxAgeMinutes != null ? opts.maxAgeMinutes * 60_000 : d.pollIntervalHours * 3_600_000);
  // Thresholds from the delivery statistics (per order category), unless the admin has set a
  // fixed delay on "Spårningen står still" / "Påminnelse om uthämtning".
  const stalledState = await getAutomationState("tracking_stalled");
  const timings = new Map<string, DeliveryTiming>();
  const timingFor = async (orderId: string) => {
    const category = await orderCategory(orderId);
    if (!timings.has(category)) timings.set(category, await deliveryTiming(category));
    return timings.get(category)!;
  };

  let query = supabaseService
    .from("fulfillments")
    .select("id, order_id, tracking_number, tracking_company, created_at, shipped_at, delivered_at, status, orders!inner(id, order_number, email, cancelled_at, is_test_order), tracking_cache(tracking_api_registered_at), shipment_tracking_state(*)")
    .not("tracking_number", "is", null)
    .is("delivered_at", null)
    .gte("created_at", sinceShipped)
    .is("orders.cancelled_at", null)
    .order("created_at", { ascending: false })
    .limit(400);
  if (opts.orderId) query = query.eq("order_id", opts.orderId);
  const { data } = await query;

  const candidates = ((data ?? []) as any[])
    .filter((f) => (f.status ?? "").toLowerCase() !== "cancelled" && !f.orders?.is_test_order)
    .map((f) => ({ f, st: Array.isArray(f.shipment_tracking_state) ? f.shipment_tracking_state[0] : f.shipment_tracking_state }))
    .filter(({ st }) => st?.status !== "Delivered" && st?.status !== "ReturnedToSender")
    .filter(({ st }) => !st?.last_checked_at || new Date(st.last_checked_at).getTime() < staleBefore)
    .sort((a, b) => (a.st?.last_checked_at ?? "").localeCompare(b.st?.last_checked_at ?? ""))
    .slice(0, opts.limit ?? 30);

  const codes = await loadCarrierCodesByName();
  for (const { f, st } of candidates) {
    if (Date.now() - started > (opts.budgetMs ?? 40_000)) break;
    run.checked += 1;
    try {
      const cache = Array.isArray(f.tracking_cache) ? f.tracking_cache[0] : f.tracking_cache;
      const code = f.tracking_company ? codes.get(normalizeCarrierName(f.tracking_company)) ?? null : null;
      await refreshTrackingCache(f.id, f.tracking_number, code, !!cache?.tracking_api_registered_at);
      const { data: fresh } = await supabaseService.from("tracking_cache").select("raw_status, events").eq("fulfillment_id", f.id).maybeSingle();
      const events = ((fresh?.events ?? []) as Array<{ timestamp: string; status: string; location?: string; description?: string }>).slice().sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
      const latest = events[0];
      const status = classifyTracking((fresh?.raw_status as any)?.status, latest?.status);
      const now = new Date().toISOString();
      const firstObservation = !st;
      const prev = st?.status ?? null;
      const patch: Record<string, unknown> = {
        fulfillment_id: f.id,
        order_id: f.order_id,
        status,
        sub_status: latest?.status ?? null,
        last_event_at: latest?.timestamp ?? st?.last_event_at ?? null,
        // Stored in Swedish: carriers in China write Chinese, and it ends up in customer e-mails.
        last_event_text: latest ? swedishEventText(latest.description, latest.location, status).slice(0, 300) : st?.last_event_text ?? null,
        last_checked_at: now,
        updated_at: now,
      };
      if (status !== prev) patch.status_changed_at = now;
      if (status === "Delivered" && !st?.delivered_at) patch.delivered_at = latest?.timestamp ?? now;
      if (status === "AvailableForPickup" && !st?.pickup_ready_at) {
        patch.pickup_ready_at = latest?.timestamp ?? now;
        patch.pickup_location = swedishLocation(latest?.location);
      }
      await supabaseService.from("shipment_tracking_state").upsert(patch, { onConflict: "fulfillment_id" });

      const to = f.orders?.email ?? null;
      const orderNo = displayOrderNumber(f.orders?.order_number);
      if (!firstObservation && status !== prev) {
        run.changed += 1;
        const p = { fulfillmentId: f.id };
        if (status === "Delivered") run.enqueued += Number(await enqueueIfEnabled("delivered", `delivered:${f.id}`, f.order_id, to, p));
        if (status === "AvailableForPickup") {
          run.enqueued += Number(await enqueueIfEnabled("ready_for_pickup", `ready_for_pickup:${f.id}`, f.order_id, to, p));
          const reminder = await getAutomationState("pickup_reminder");
          const days = reminder?.customDelay && reminder.delayMinutes ? reminder.delayMinutes / 1440 : (await timingFor(f.order_id)).pickupReminderDays;
          run.enqueued += Number(await enqueueIfEnabled("pickup_reminder", `pickup_reminder:${f.id}`, f.order_id, to, p, new Date(Date.now() + days * DAY)));
          await notify({ kind: "pickup_waiting", title: `Paket att hämta – ${orderNo}`, body: (patch.pickup_location as string) ?? null, link: `/admin/orders/${f.order_id}`, dedupeKey: `pickup:${f.id}` });
        }
        if (status === "OutForDelivery") run.enqueued += Number(await enqueueIfEnabled("out_for_delivery", `out_for_delivery:${f.id}`, f.order_id, to, p));
        if (status === "DeliveryFailure") {
          run.enqueued += Number(await enqueueIfEnabled("delivery_failed", `delivery_failed:${f.id}`, f.order_id, to, p));
          await notify({ kind: "delivery_failed", title: `Misslyckad leverans – ${orderNo}`, body: (patch.last_event_text as string) ?? null, link: `/admin/orders/${f.order_id}`, dedupeKey: `delivery_failed:${f.id}` });
          run.alerts += 1;
        }
        if (status === "ReturnedToSender") {
          run.enqueued += Number(await enqueueIfEnabled("returned_to_sender", `returned_to_sender:${f.id}`, f.order_id, to, p));
          await openInternalCase(f.order_id, to, orderNo, (patch.last_event_text as string) ?? "");
          await notify({ kind: "returned_to_sender", title: `Paket på väg tillbaka – ${orderNo}`, body: (patch.last_event_text as string) ?? null, link: `/admin/orders/${f.order_id}`, dedupeKey: `rts:${f.id}` });
          run.alerts += 1;
        }
      } else if (!firstObservation && latest && latest.timestamp !== st?.last_event_at && status === "InTransit") {
        // A minor update: at most one e-mail per 3 days per shipment (off by default).
        const bucket = Math.floor(Date.now() / (3 * DAY));
        run.enqueued += Number(await enqueueIfEnabled("tracking_update", `tracking_update:${f.id}:${bucket}`, f.order_id, to, { fulfillmentId: f.id }));
      }

      // Slower than 9 of 10 parcels, or no carrier event for longer than 9 of 10 gaps between
      // updates (delivery statistics). The tracking was just re-read from the carrier above.
      // One alert and at most one customer e-mail per shipment.
      if (status !== "Delivered" && status !== "ReturnedToSender" && !st?.stalled_alerted_at) {
        const t = await timingFor(f.order_id);
        const gapDays = stalledState?.customDelay && stalledState.delayMinutes ? stalledState.delayMinutes / 1440 : t.stalledGapDays;
        const lastActivity = new Date((patch.last_event_at as string) ?? f.shipped_at ?? f.created_at).getTime();
        const shippedAt = new Date(f.shipped_at ?? f.created_at).getTime();
        const late = Date.now() - shippedAt > t.lateAfterShippedDays * DAY;
        const stalled = Date.now() - lastActivity > gapDays * DAY;
        if (late || stalled) {
          await supabaseService.from("shipment_tracking_state").update({ stalled_alerted_at: now }).eq("fulfillment_id", f.id);
          const why = late ? `Paketet har varit på väg i ${Math.round((Date.now() - shippedAt) / DAY)} dagar (normalt högst ${t.lateAfterShippedDays}).` : `Ingen ny händelse på ${Math.round((Date.now() - lastActivity) / DAY)} dagar (normalt högst ${gapDays}).`;
          await notify({ kind: "tracking_stalled", title: `${late ? "Försenad leverans" : "Spårningen står still"} – ${orderNo}`, body: `${why} ${f.tracking_number}`, link: `/admin/orders/${f.order_id}`, dedupeKey: `stalled:${f.id}` });
          run.alerts += 1;
          if (d.stalledCustomerEmail && !firstObservation) {
            run.enqueued += Number(await enqueueIfEnabled("tracking_stalled", `tracking_stalled:${f.id}`, f.order_id, to, { fulfillmentId: f.id, customerEmail: true, reason: late ? "late" : "stalled" }));
          }
        }
      }
    } catch (err) {
      run.errors += 1;
      console.error("pollShipments failed for", f.id, err);
    }
  }
  return run;
}

/** "Paket på väg tillbaka": an open, high-priority thread in the inbox so someone follows it up. */
async function openInternalCase(orderId: string, email: string | null, orderNo: string, eventText: string) {
  if (!email) return;
  const { data: existing } = await supabaseService.from("email_conversations").select("id").eq("order_id", orderId).contains("tags", ["returned_to_sender"]).limit(1);
  if ((existing ?? []).length) return;
  const subject = `Paket på väg tillbaka till avsändaren – ${orderNo}`;
  const { data: conv } = await supabaseService
    .from("email_conversations")
    .insert({
      customer_email: email.toLowerCase(),
      subject,
      status: "open",
      priority: "high",
      order_id: orderId,
      source: "manual",
      tags: ["returned_to_sender", "internt"],
      needs_reply: true,
      snippet: eventText.slice(0, 180),
      search_text: normalizeSearch(`${email} ${subject} ${eventText}`),
    })
    .select("id")
    .single();
  if (conv) {
    await supabaseService.from("email_conversation_notes").insert({ conversation_id: conv.id, body: `Skapat automatiskt: fraktbolaget rapporterar att paketet skickas tillbaka. ${eventText}`.trim() });
  }
}
