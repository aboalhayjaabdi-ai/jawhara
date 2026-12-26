import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEstimateModel, estimateDelivery, eventStage } from "@/lib/tracking/delivery-estimate";

test("tracking events are placed on the right step of the journey", () => {
  assert.equal(eventStage({ timestamp: "", status: "InTransit_Other", description: "Hand over to airline." }), 2);
  assert.equal(eventStage({ timestamp: "", status: "InTransit_CustomsReleased", description: "目的国清关完成【HEL】" }), 4);
  assert.equal(eventStage({ timestamp: "", status: "InTransit_Other", location: "SWEDEN", description: "Vi har fått en beställning på en leverans och väntar på paketet" }), 0);
  assert.equal(eventStage({ timestamp: "", status: "InTransit_Other", description: "Paket har ankommit till vår terminal" }), 5);
  assert.equal(eventStage({ timestamp: "", status: "Delivered_Other", description: "" }), 7);
});

const day = (d: number, h = 12) => new Date(Date.UTC(2026, 11, d, h)).toISOString();
const history = Array.from({ length: 30 }, (_, i) => ({
  trackingNumber: `ZS${i}`,
  company: "China Post",
  shippedAt: day(1),
  events: [
    { timestamp: day(2), status: "InTransit_PickedUp", description: "" },
    { timestamp: day(10), status: "InTransit_CustomsReleased", description: "目的国清关完成【HEL】" },
    { timestamp: day(13 + (i % 3)), status: "Delivered_Other", description: "" },
  ],
}));

test("the estimate comes from the furthest step the parcel has reached", () => {
  const model = buildEstimateModel(history);
  const parcel = { trackingNumber: "ZS999", company: null, shippedAt: day(15), events: [{ timestamp: day(24, 10), status: "InTransit_CustomsReleased", description: "目的国清关完成【HEL】" }] };
  assert.deepEqual(estimateDelivery(model, parcel, Date.parse(day(24, 14))), { from: "2026-12-27", to: "2026-12-29" });
});

test("no estimate for delivered parcels or when nothing comparable is left", () => {
  const model = buildEstimateModel(history);
  const delivered = { trackingNumber: "ZS1", company: null, shippedAt: day(1), events: [{ timestamp: day(5), status: "Delivered_Other" }] };
  assert.equal(estimateDelivery(model, delivered, Date.parse(day(6))), null);
  const slow = { trackingNumber: "ZS2", company: null, shippedAt: day(1), events: [{ timestamp: day(2), status: "InTransit_CustomsReleased", description: "目的国清关完成【HEL】" }] };
  assert.equal(estimateDelivery(model, slow, Date.parse(day(20))), null);
});
