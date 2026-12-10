import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, renderTemplate, renderSupportReply, type EmailData } from "@/lib/email/system/catalog";
import { sampleEmailData } from "@/lib/email/system/samples";
import { EMOJI_RE, SIGN_OFF_RE } from "./helpers";

const UNSUB = "https://www.jawhara.se/api/email/unsubscribe?t=exempel";

function checkClean(key: string, r: ReturnType<typeof renderTemplate>) {
  assert.equal(r.error, null, `${key}: ${r.error}`);
  for (const [part, s] of [["subject", r.subject], ["html", r.html], ["text", r.text], ["preheader", r.preheader]] as const) {
    assert.ok(!s.includes("{{"), `${key} ${part}: unreplaced {{`);
    assert.ok(!/\bundefined\b/.test(s), `${key} ${part}: undefined`);
    assert.ok(!/>\s*null\s*</.test(s) && !/\bnull\b/.test(part === "html" ? "" : s), `${key} ${part}: null`);
    assert.ok(!/\bNaN\b/.test(s), `${key} ${part}: NaN`);
    assert.ok(!EMOJI_RE.test(s), `${key} ${part}: emoji`);
    assert.ok(!SIGN_OFF_RE.test(s), `${key} ${part}: "Mvh Kundservice"`);
  }
  assert.ok(!/gradient/i.test(r.html), `${key}: gradient`);
  assert.ok(!/href="(undefined|null|)"/.test(r.html), `${key}: broken link`);
  assert.ok(r.subject.trim().length > 0, `${key}: empty subject`);
  // Nothing internal may reach a customer.
  assert.ok(!/inköpspris|(?<![a-zåäö])leverantör|1688|intern anteckning|service_role|sk-ant-/i.test(r.html), `${key}: internal data`);
}

test("there is a sizeable catalogue with unique keys", () => {
  assert.ok(TEMPLATES.length >= 40);
  assert.equal(new Set(TEMPLATES.map((t) => t.key)).size, TEMPLATES.length);
});

for (const def of TEMPLATES) {
  test(`renders cleanly: ${def.key}`, async () => {
    const data = await sampleEmailData(def);
    const r = renderTemplate(def, def.defaults, data);
    checkClean(def.key, r);
    if (def.footer === "marketing") {
      assert.ok(r.html.includes(`href="${UNSUB}"`), `${def.key}: unsubscribe link missing`);
      assert.ok(/Avregistrera/.test(r.html));
    }
    if (def.footer === "support") assert.ok(!r.html.includes("Avregistrera"));
  });

  test(`renders without a first name: ${def.key}`, async () => {
    const data = await sampleEmailData(def);
    const vars = { ...data.vars, firstName: null, customerName: null };
    const r = renderTemplate(def, def.defaults, { ...data, vars });
    checkClean(def.key, r);
    for (const s of [r.html, r.text, r.subject]) {
      assert.ok(!/Hej\s+[,!.]/.test(s), `${def.key}: "Hej ," left behind`);
      assert.ok(!/Hej Sara/.test(s), `${def.key}: greeting still uses the sample name`);
    }
  });

  test(`renders with minimal data: ${def.key}`, () => {
    const data: EmailData = { vars: { orderNumber: "#1001" }, unsubscribeUrl: def.footer === "marketing" ? UNSUB : null };
    const r = renderTemplate(def, def.defaults, data);
    // With almost no data the render must either be clean or refuse with a reason -- never broken.
    if (r.error === null) checkClean(def.key, r);
    else assert.match(r.error, /\S/);
  });
}

test("marketing templates refuse to render without an unsubscribe link", async () => {
  const marketing = TEMPLATES.filter((t) => t.footer === "marketing");
  assert.ok(marketing.length > 0);
  for (const def of marketing) {
    const data = await sampleEmailData(def);
    const r = renderTemplate(def, def.defaults, { ...data, unsubscribeUrl: null });
    assert.equal(r.error, "Avregistreringslänk saknas i marknadsföringsmejl", def.key);
  }
});

test("an unreplaced variable in edited content is refused", () => {
  const def = TEMPLATES.find((t) => t.key === "shipping_confirmation")!;
  const content = { ...def.defaults, heading: "Hej {{ okand variabel }}" };
  const r = renderTemplate(def, content, { vars: {} });
  assert.notEqual(r.error, null);
});

test("customer-provided text is escaped", () => {
  const def = TEMPLATES.find((t) => t.key === "order_confirmation")!;
  const r = renderTemplate(def, def.defaults, { vars: { firstName: "<script>alert(1)</script>", orderNumber: "#1001" } });
  assert.ok(!r.html.includes("<script>alert(1)"));
});

test("test banner is shown when asked for", () => {
  const def = TEMPLATES.find((t) => t.key === "delivered")!;
  const r = renderTemplate(def, def.defaults, { vars: { orderNumber: "#1001" } }, { testBanner: "TESTMEJL" });
  assert.ok(r.html.includes("TESTMEJL"));
  assert.ok(!r.text.includes("TESTMEJL"), "banner is skipped in the text version");
});

test("support reply: no footer, no logo, text kept as written", () => {
  const r = renderSupportReply("Hej Sara,\n\nDitt paket är på väg.", "Re: Min order");
  assert.equal(r.subject, "Re: Min order");
  assert.ok(r.html.includes("Ditt paket är på väg."));
  assert.ok(!r.html.includes("Avregistrera"));
  assert.ok(!r.html.includes("logo-v1.png"));
});
