import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createToken, verifyToken, unsubscribeUrl, cartRecoveryUrl } from "@/lib/email/system/links";
import { resolveRange } from "@/lib/email/admin/range";

test("createToken / verifyToken round trip", () => {
  const t = createToken("unsub", "sara@example.com", 1);
  assert.equal(verifyToken("unsub", t), "sara@example.com");
  const u = createToken("cart", "gid-123:1", 30);
  assert.equal(verifyToken("cart", u), "gid-123:1");
  assert.equal(verifyToken("click", createToken("click", "åäö ✓ unicode", 1)), "åäö ✓ unicode");
});

test("a token for one purpose never validates for another", () => {
  const t = createToken("unsub", "sara@example.com", 1);
  assert.equal(verifyToken("cart", t), null);
  assert.equal(verifyToken("click", t), null);
});

test("expired, tampered and malformed tokens are refused", () => {
  assert.equal(verifyToken("unsub", createToken("unsub", "a@b.se", -1)), null, "expired");
  const t = createToken("unsub", "sara@example.com", 1);
  const [, exp, sig] = t.split(".");
  const forged = `${Buffer.from("other@example.com").toString("base64url")}.${exp}.${sig}`;
  assert.equal(verifyToken("unsub", forged), null, "value swapped");
  const longer = `${t.split(".")[0]}.${(parseInt(exp, 36) + 86400 * 365).toString(36)}.${sig}`;
  assert.equal(verifyToken("unsub", longer), null, "expiry extended");
  for (const bad of [null, undefined, "", "a.b", "a.b.c.d", "x".repeat(601), `${t}x`]) assert.equal(verifyToken("unsub", bad as string), null, String(bad));
});

test("tokens depend on the server secret", () => {
  const t = createToken("unsub", "sara@example.com", 1);
  const saved = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "another-secret";
  try {
    assert.equal(verifyToken("unsub", t), null);
  } finally {
    process.env.SUPABASE_SERVICE_ROLE_KEY = saved;
  }
});

test("unsubscribe and cart links", () => {
  const u = new URL(unsubscribeUrl("  Sara@Example.COM "));
  assert.equal(u.origin + u.pathname, "https://www.jawhara.se/api/email/unsubscribe");
  assert.equal(verifyToken("unsub", u.searchParams.get("t")), "sara@example.com");
  const c = new URL(cartRecoveryUrl("abc", 2));
  assert.ok(c.pathname.startsWith("/r/"));
  assert.equal(verifyToken("cart", decodeURIComponent(c.pathname.slice(3))), "abc:2");
});

const iso = (d: Date) => d.toISOString();

test("resolveRange: today and yesterday in Swedish winter time", () => {
  // 00:30 Swedish time on 10 Dec = 23:30 UTC on 9 Dec.
  const now = new Date("2026-12-09T23:30:00Z");
  const today = resolveRange("today", undefined, undefined, now);
  assert.equal(iso(today.from), "2026-12-09T23:00:00.000Z");
  assert.equal(iso(today.to), "2026-12-10T23:00:00.000Z");
  const y = resolveRange("yesterday", undefined, undefined, now);
  assert.equal(iso(y.from), "2026-12-08T23:00:00.000Z");
  assert.equal(iso(y.to), "2026-12-09T23:00:00.000Z");
});

test("resolveRange: summer time", () => {
  const now = new Date("2026-07-15T10:00:00Z");
  const r = resolveRange("today", undefined, undefined, now);
  assert.equal(iso(r.from), "2026-07-14T22:00:00.000Z");
  assert.equal(iso(r.to), "2026-07-15T22:00:00.000Z");
});

test("resolveRange: across the DST changes", () => {
  // Spring forward 2026-03-29: that day is 23 hours long.
  const spring = resolveRange("custom", "2026-03-29", "2026-03-29");
  assert.equal(iso(spring.from), "2026-03-28T23:00:00.000Z");
  assert.equal(iso(spring.to), "2026-03-29T22:00:00.000Z");
  // Fall back 2026-10-25: 25 hours.
  const fall = resolveRange("custom", "2026-10-25", "2026-10-25");
  assert.equal(iso(fall.from), "2026-10-24T22:00:00.000Z");
  assert.equal(iso(fall.to), "2026-10-25T23:00:00.000Z");
  assert.equal(fall.label, "2026-10-25 – 2026-10-25");
});

test("resolveRange: 7d, 30d, month and last month", () => {
  const now = new Date("2026-03-02T12:00:00Z");
  const d7 = resolveRange("7d", undefined, undefined, now);
  assert.equal(iso(d7.from), "2026-02-23T23:00:00.000Z");
  assert.equal(iso(d7.to), "2026-03-02T23:00:00.000Z");
  const d30 = resolveRange(undefined, undefined, undefined, now);
  assert.equal(d30.key, "30d");
  assert.equal(iso(d30.from), "2026-01-31T23:00:00.000Z");
  const m = resolveRange("month", undefined, undefined, now);
  assert.equal(iso(m.from), "2026-02-28T23:00:00.000Z");
  const lm = resolveRange("last_month", undefined, undefined, now);
  assert.equal(iso(lm.from), "2026-01-31T23:00:00.000Z");
  assert.equal(iso(lm.to), "2026-02-28T23:00:00.000Z");
  // Last month that spans the summer-time change.
  const apr = resolveRange("last_month", undefined, undefined, new Date("2026-04-10T12:00:00Z"));
  assert.equal(iso(apr.from), "2026-02-28T23:00:00.000Z");
  assert.equal(iso(apr.to), "2026-03-31T22:00:00.000Z");
});

test("resolveRange: custom ranges are validated and ordered", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const swapped = resolveRange("custom", "2026-12-05", "2026-12-01", now);
  assert.equal(iso(swapped.from), "2026-11-30T23:00:00.000Z");
  assert.equal(iso(swapped.to), "2026-12-05T23:00:00.000Z");
  const junk = resolveRange("custom", "'; drop", "x", now);
  assert.equal(iso(junk.from), "2026-11-10T23:00:00.000Z");
  assert.equal(iso(junk.to), "2026-12-10T23:00:00.000Z");
  assert.equal(resolveRange("nonsense", undefined, undefined, now).key, "30d");
});
