import { test } from "node:test";
import assert from "node:assert/strict";
import { CJK, swedishEventText, swedishTrackingText, swedishLocation } from "@/lib/tracking/swedish-text";

const stored = [
  "邮件离开【深圳国际直属跨境营业部】，正在发往【广商中心】, 深圳市",
  "已妥投【SE Norsborg】, Norsborg,Norsborg,145 57",
  "已妥投【SE Lund Lund，Lund，226 54】, Lund,Lund,226 54",
  "邮件到达处理中心【SE Trollhättan】, Early Bird Stockholm Syd",
  "启运【中国】, HKG",
  "未知的事件【某地】",
];

test("stored Chinese tracking lines become Swedish without Chinese or places in China", () => {
  for (const s of stored) {
    const out = swedishTrackingText(s, "InTransit")!;
    assert.ok(out, s);
    assert.ok(!CJK.test(out), `${s} -> ${out}`);
    assert.ok(!/shenzhen|hkg|china|kina/i.test(out), `${s} -> ${out}`);
  }
  assert.equal(swedishTrackingText(stored[1], "Delivered"), "Paketet har levererats, Norsborg");
  assert.equal(swedishTrackingText(stored[4], "InTransit"), "Paketet har skickats");
  assert.equal(swedishTrackingText(stored[5], "InTransit"), "Under transport");
});

test("English carrier text is translated, unknown English falls back to the status label", () => {
  assert.equal(swedishEventText("Arrived at sort facility", "Stockholm, SE", "InTransit"), "Ankommit till sorteringsterminal, Stockholm");
  assert.equal(swedishEventText("Departed from facility", "Hong Kong", "InTransit"), "Avgått från terminal");
  assert.equal(swedishEventText("Some unknown english event", null, "OutForDelivery"), "Ute för leverans");
  assert.equal(swedishEventText("Paketet har lämnats ut till mottagaren", "Malmö", "Delivered"), "Paketet har lämnats ut till mottagaren, Malmö");
});

test("Swedish lines stored by the poller are kept as they are", () => {
  assert.equal(swedishTrackingText("Paketet har levererats, Stockholm", "Delivered"), "Paketet har levererats, Stockholm");
  assert.equal(swedishLocation("深圳市"), null);
  assert.equal(swedishLocation("SE Göteborg, Göteborg, 413 11"), "Göteborg");
});

import { addBusinessDays } from "@/lib/email/system/business-days";

test("business days skip weekends", () => {
  // Friday 11 Dec 2026 + 1 business day = Monday 14 Dec.
  assert.equal(addBusinessDays(new Date("2026-12-11T10:00:00Z"), 1).toISOString().slice(0, 10), "2026-12-14");
  assert.equal(addBusinessDays(new Date("2026-12-11T10:00:00Z"), 5).toISOString().slice(0, 10), "2026-12-18");
});
