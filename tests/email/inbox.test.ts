import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { stripQuoted, senderAuthenticated } from "@/lib/email/inbox/ingest";
import { verifySvixSignature } from "@/lib/email/inbox/resend-inbound";
import { classifyTracking } from "@/lib/email/automations/tracking-poll";

test("stripQuoted removes the quoted history", () => {
  assert.equal(stripQuoted("Var är mitt paket?\n\nDen 3 dec. 2026 kl. 10:12 skrev Jawhara <support@jawhara.se>:\n> Hej Sara,\n> Paketet är skickat."), "Var är mitt paket?");
  assert.equal(stripQuoted("Thanks!\n\nOn Tue, Dec 1, 2026 at 9:00 AM Jawhara <support@jawhara.se> wrote:\n> Hello"), "Thanks!");
  assert.equal(stripQuoted("Se nedan.\n\n-------- Ursprungligt meddelande --------\nFrån: Jawhara\nHej"), "Se nedan.");
  assert.equal(stripQuoted("Hej\nFrån: Jawhara <support@jawhara.se>\nSkickat: idag"), "Hej");
  assert.equal(stripQuoted("Hej\nFrom: Jawhara <support@jawhara.se>\nSent: today"), "Hej");
  assert.equal(stripQuoted("Svar ovan\r\n\r\nDen 1 dec. 2026 kl. 09:00 skrev Jawhara <support@jawhara.se>:\r\n> x"), "Svar ovan");
});

test("stripQuoted drops '>' lines and keeps plain messages", () => {
  assert.equal(stripQuoted("Mitt svar\n> citerat\n> mer"), "Mitt svar");
  assert.equal(stripQuoted("Bara en fråga om storlek."), "Bara en fråga om storlek.");
  // Never returns nothing: if everything looks quoted the original is kept.
  assert.equal(stripQuoted("> allt citerat"), "> allt citerat");
});

test("senderAuthenticated", () => {
  assert.equal(senderAuthenticated({}), true, "no header -> not judged");
  assert.equal(senderAuthenticated({ "Authentication-Results": "mx.resend.com; spf=pass; dkim=pass; dmarc=pass" }), true);
  assert.equal(senderAuthenticated({ "authentication-results": "mx; dmarc=fail (p=reject)" }), false);
  assert.equal(senderAuthenticated({ "Authentication-Results": "mx; spf=fail; dkim=none" }), false);
  assert.equal(senderAuthenticated({ "Authentication-Results": "mx; spf=softfail; dkim=fail" }), false);
  assert.equal(senderAuthenticated({ "Authentication-Results": "mx; spf=fail; dkim=pass" }), true, "DKIM alone is enough");
  assert.equal(senderAuthenticated({ "Authentication-Results": "mx; spf=pass; dkim=none" }), true, "SPF alone is enough");
});

const SECRET_BYTES = Buffer.from("testsecret-for-unit-tests-only!!");
const SECRET = `whsec_${SECRET_BYTES.toString("base64")}`;

function sign(id: string, ts: string, body: string, key = SECRET_BYTES) {
  return crypto.createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
}

test("verifySvixSignature accepts a valid signature", () => {
  const body = JSON.stringify({ type: "email.received", data: { email_id: "abc" } });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = sign("msg_1", ts, body);
  assert.equal(verifySvixSignature(body, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, SECRET), true);
  // Several signatures (key rotation): any match counts.
  assert.equal(verifySvixSignature(body, { id: "msg_1", timestamp: ts, signature: `v1,AAAA v1,${sig}` }, SECRET), true);
});

test("verifySvixSignature refuses tampering, wrong keys, old timestamps and missing parts", () => {
  const body = '{"a":1}';
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = sign("msg_1", ts, body);
  const h = { id: "msg_1", timestamp: ts, signature: `v1,${sig}` };
  assert.equal(verifySvixSignature('{"a":2}', h, SECRET), false, "body changed");
  assert.equal(verifySvixSignature(body, { ...h, id: "msg_2" }, SECRET), false, "id changed");
  assert.equal(verifySvixSignature(body, h, `whsec_${Buffer.from("another-key").toString("base64")}`), false, "wrong key");
  assert.equal(verifySvixSignature(body, h, undefined), false, "no secret configured");
  assert.equal(verifySvixSignature(body, { ...h, signature: null }, SECRET), false);
  assert.equal(verifySvixSignature(body, { ...h, signature: "v1," }, SECRET), false);
  assert.equal(verifySvixSignature(body, { ...h, timestamp: "abc" }, SECRET), false);
  const old = String(Math.floor(Date.now() / 1000) - 600);
  assert.equal(verifySvixSignature(body, { id: "msg_1", timestamp: old, signature: `v1,${sign("msg_1", old, body)}` }, SECRET), false, "replay");
});

test("classifyTracking", () => {
  assert.equal(classifyTracking("Delivered", null), "Delivered");
  assert.equal(classifyTracking("InTransit", "Delivered_Other"), "Delivered");
  assert.equal(classifyTracking("Exception", "Exception_Returning"), "ReturnedToSender");
  assert.equal(classifyTracking("Exception", "Exception_Returned"), "ReturnedToSender");
  assert.equal(classifyTracking("AvailableForPickup", null), "AvailableForPickup");
  assert.equal(classifyTracking("InTransit", "AvailableForPickup_Other"), "AvailableForPickup");
  assert.equal(classifyTracking("OutForDelivery", null), "OutForDelivery");
  assert.equal(classifyTracking("DeliveryFailure", "DeliveryFailure_NoBody"), "DeliveryFailure");
  assert.equal(classifyTracking("Exception", "Exception_Other"), "Exception");
  assert.equal(classifyTracking("InfoReceived", null), "InfoReceived");
  assert.equal(classifyTracking("NotFound", null), "NotFound");
  assert.equal(classifyTracking("Expired", null), "Expired");
  assert.equal(classifyTracking("InTransit", "InTransit_PickedUp"), "InTransit");
  assert.equal(classifyTracking(null, null), "InTransit");
  assert.equal(classifyTracking("  Delivered ", undefined), "Delivered");
});

test("stripQuoted handles Apple Mail and Outlook-style headers", () => {
  assert.equal(stripQuoted("Okej tack\n\n3 dec. 2026 kl. 10:12 skrev Jawhara <support@jawhara.se>:\n\n> Hej"), "Okej tack");
  // An ordinary sentence with "skrev" is kept.
  assert.equal(stripQuoted("Jag skrev till er i går men fick inget svar."), "Jag skrev till er i går men fick inget svar.");
});
