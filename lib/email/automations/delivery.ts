import { supabaseService } from "@/lib/supabase/service-client";
import { orderVars, unshippedItems, type OrderContext, type ShipmentInfo } from "@/lib/email/system/order-context";
import { shipmentSteps } from "@/lib/email/system/catalog";
import { formatDate } from "@/lib/email/system/format";
import type { AutomationHandler, JobRow, PrepareResult } from "@/lib/email/system/types";
import { orderForJob } from "./order";
import { swedishLocation, swedishTrackingText } from "@/lib/tracking/swedish-text";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/delivery.ts must never be imported into client code");
}

type Loaded = { ctx: OrderContext; shipment: ShipmentInfo; state: Record<string, any> | null };

async function loadShipment(job: JobRow): Promise<Loaded | { skip: string }> {
  const ctx = await orderForJob(job, { allowCancelled: false });
  if ("skip" in ctx) return ctx;
  const fulfillmentId = job.payload?.fulfillmentId;
  const shipment = ctx.shipments.find((s) => s.id === fulfillmentId);
  if (!shipment) return { skip: "Försändelsen finns inte längre" };
  const { data: state } = await supabaseService.from("shipment_tracking_state").select("*").eq("fulfillment_id", shipment.id).maybeSingle();
  // Carrier texts in Swedish only (older rows may hold Chinese or English).
  if (state) {
    state.last_event_text = swedishTrackingText(state.last_event_text, state.status);
    state.pickup_location = swedishLocation(state.pickup_location);
  }
  return { ctx, shipment, state: state ?? null };
}

const isDelivered = (l: Loaded) => !!(l.shipment.deliveredAt || l.state?.delivered_at || l.state?.status === "Delivered");

function base(l: Loaded, job: JobRow, templateKey: string, stage: Parameters<typeof shipmentSteps>[0] | null): PrepareResult {
  return {
    to: l.ctx.email ?? job.to_email ?? "",
    templateKey,
    orderId: l.ctx.id,
    customerId: l.ctx.customerId,
    data: {
      vars: orderVars(l.ctx, { carrier: l.shipment.carrier, trackingNumber: l.shipment.trackingNumber, pickupLocation: l.state?.pickup_location ?? null, trackingStatus: l.state?.last_event_text ?? null }),
      steps: stage ? shipmentSteps(stage) : undefined,
      shipments: l.shipment.trackingNumber ? [{ trackingNumber: l.shipment.trackingNumber, carrier: l.shipment.carrier }] : [],
      buttonUrl: l.ctx.trackingPageUrl,
    },
  };
}

function handler(templateKey: string, stage: Parameters<typeof shipmentSteps>[0] | null, check?: (l: Loaded, job: JobRow) => string | null, extend?: (r: Exclude<PrepareResult, { skip: string }>, l: Loaded, job: JobRow) => void): AutomationHandler {
  return {
    async prepare(job) {
      const l = await loadShipment(job);
      if ("skip" in l) return l;
      const reason = check?.(l, job);
      if (reason) return { skip: reason };
      const r = base(l, job, templateKey, stage) as Exclude<PrepareResult, { skip: string }>;
      extend?.(r, l, job);
      return r;
    },
  };
}

const notDelivered = (l: Loaded) => (isDelivered(l) ? "Paketet är redan levererat" : null);

export const DELIVERY_HANDLERS: Record<string, AutomationHandler> = {
  tracking_update: handler("tracking_update", "in_transit", (l) => notDelivered(l) ?? (l.state?.last_event_text ? null : "Ingen spårningshändelse att berätta om"), (r, l) => {
    r.data.facts = [
      ["Senaste händelse", l.state?.last_event_text ?? null],
      ["Tid", formatDate(l.state?.last_event_at, { withTime: true }) || null],
    ];
  }),
  // Slower than normal (from the delivery statistics) or no tracking update for unusually long.
  // The tracking was re-read from the carrier right before this was queued.
  tracking_stalled: handler("tracking_stalled", "in_transit", (l, job) => notDelivered(l) ?? (job.payload?.customerEmail ? null : "Endast intern varning (kundmejl avstängt)"), (r, l, job) => {
    r.data.facts = [
      ["Senaste händelse", l.state?.last_event_text ?? null],
      ["Tid", formatDate(l.state?.last_event_at, { withTime: true }) || null],
    ];
    if (job.payload?.reason === "late") {
      r.contentOverride = {
        subject: "Din leverans tar lite längre tid än vanligt – {{orderNumber}}",
        preheader: "Vi har kontrollerat spårningen åt dig.",
        heading: "Din leverans tar lite längre tid",
        introHtml: "<p>Hej {{firstName}},</p><p>Ditt paket är på väg men tar längre tid än våra leveranser brukar. Vi har kontrollerat spårningen hos transportören, och den senaste händelsen ser du nedan. Vi fortsätter att bevaka paketet och hör av oss om något behöver göras.</p>",
      };
    }
  }),
  out_for_delivery: handler("out_for_delivery", "in_transit", notDelivered),
  ready_for_pickup: handler("ready_for_pickup", "in_transit", notDelivered, (r, l) => {
    r.data.facts = [["Utlämningsställe", l.state?.pickup_location ?? null]];
  }),
  pickup_reminder: handler("pickup_reminder", null, (l) => notDelivered(l) ?? (l.state?.pickup_ready_at ? null : "Paketet har inte rapporterats som hämtningsbart"), (r, l) => {
    r.data.facts = [
      ["Utlämningsställe", l.state?.pickup_location ?? null],
      ["Har kunnat hämtas sedan", formatDate(l.state?.pickup_ready_at) || null],
    ];
  }),
  delivered: handler("delivered", "delivered", (l) => (isDelivered(l) ? null : "Paketet är inte levererat enligt fraktbolaget"), (r, l) => {
    // Partial: other shipments not delivered yet, or items not shipped at all.
    const otherOpen = l.ctx.shipments.filter((s) => s.id !== l.shipment.id && !s.deliveredAt && s.carrierStatus !== "Delivered");
    const remaining = unshippedItems(l.ctx);
    const pendingItems = [...otherOpen.flatMap((s) => s.items), ...remaining];
    r.data.items = l.shipment.items;
    if (pendingItems.length) {
      r.data.headingOverride = "En del av din beställning har levererats";
      r.data.subjectOverride = "En del av din beställning har levererats";
      r.data.noticeHtml = "Det här paketet innehöll en del av din beställning. Resten är på väg eller skickas separat, och du får ett mejl när det har levererats.";
      r.data.remainingItems = pendingItems;
      r.data.remainingTitle = "Återstår";
    }
  }),
  delivery_failed: handler("delivery_failed", "in_transit", notDelivered, (r, l) => {
    r.data.facts = [["Fraktbolagets meddelande", l.state?.last_event_text ?? null]];
  }),
  returned_to_sender: handler("returned_to_sender", null, notDelivered),
};
