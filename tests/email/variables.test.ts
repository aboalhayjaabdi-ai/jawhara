import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillVariables, assertCleanOutput, usedVariables, unknownVariables } from "@/lib/email/system/variables";
import { sanitizeTemplateHtml, sanitizePlain } from "@/lib/email/system/sanitize";

test("fillVariables replaces values", () => {
  assert.equal(fillVariables("Hej {{firstName}}, order {{ orderNumber }}", { firstName: "Sara", orderNumber: "#1001" }), "Hej Sara, order #1001");
});

test("fillVariables removes a missing name with its leading space", () => {
  assert.equal(fillVariables("Hej {{firstName}},", {}), "Hej,");
  assert.equal(fillVariables("Hej {{firstName}}!", { firstName: null }), "Hej!");
  assert.equal(fillVariables("Hej {{firstName}},", { firstName: "undefined" }), "Hej,");
  assert.equal(fillVariables("Hej {{firstName}},", { firstName: "  " }), "Hej,");
  assert.equal(fillVariables("Totalt {{x}} kr", { x: Number.NaN }), "Totalt kr");
});

test("fillVariables uses the fallback", () => {
  assert.equal(fillVariables("Hej {{firstName|där}},", {}), "Hej där,");
  assert.equal(fillVariables("Hej {{firstName | där}},", { firstName: "Sara" }), "Hej Sara,");
});

test("fillVariables escapes in html mode only", () => {
  assert.equal(fillVariables("{{a}}", { a: "<b>&" }, "html"), "&lt;b&gt;&amp;");
  assert.equal(fillVariables("{{a}}", { a: "<b>&" }, "text"), "<b>&");
});

test("fillVariables handles empty templates and numbers", () => {
  assert.equal(fillVariables(null, {}), "");
  assert.equal(fillVariables(undefined, {}), "");
  assert.equal(fillVariables("{{n}} st", { n: 0 }), "0 st");
});

test("usedVariables and unknownVariables", () => {
  assert.deepEqual(usedVariables("{{a}} {{ b|x }} {{a}}"), ["a", "b"]);
  assert.deepEqual(unknownVariables("{{a}} {{c}}", ["a", "b"]), ["c"]);
});

test("assertCleanOutput", () => {
  assert.equal(assertCleanOutput("<p>Hej</p>", "Ämne"), null);
  assert.equal(assertCleanOutput("<p>{{firstName}}</p>", "Ämne"), "Oersatt variabel i mejlet");
  assert.equal(assertCleanOutput("<p>Hej</p>", "Order {{orderNumber}}"), "Oersatt variabel i mejlet");
  assert.equal(assertCleanOutput("<td>undefined</td>", "Ämne"), "Tomt värde (undefined/null) i mejlet");
  assert.equal(assertCleanOutput("<td> null </td>", "Ämne"), "Tomt värde (undefined/null) i mejlet");
  assert.equal(assertCleanOutput("<p>Hej</p>", "Order undefined"), "Tomt värde (undefined/null) i mejlet");
  assert.equal(assertCleanOutput('<a href="undefined">x</a>', "Ämne"), "Trasig länk i mejlet");
  assert.equal(assertCleanOutput('<a href="">x</a>', "Ämne"), "Trasig länk i mejlet");
  // "null" inside ordinary words is fine.
  assert.equal(assertCleanOutput("<p>Nullställ</p>", "Ämne"), null);
});

test("sanitizeTemplateHtml removes scripts and dangerous markup", () => {
  assert.equal(sanitizeTemplateHtml("<p>Hej</p><script>alert(1)</script>"), "<p>Hej</p>");
  assert.equal(sanitizeTemplateHtml("<p onclick=\"x()\" style=\"color:red\">Hej</p>"), "<p>Hej</p>");
  assert.equal(sanitizeTemplateHtml("<img src=x onerror=alert(1)><p>a</p>"), "<p>a</p>");
  assert.equal(sanitizeTemplateHtml("<iframe src=\"https://evil\"></iframe>ok"), "ok");
  assert.equal(sanitizeTemplateHtml("<style>p{}</style><!-- x --><p>a</p>"), "<p>a</p>");
  assert.equal(sanitizeTemplateHtml("<SCRIPT>bad()</SCRIPT>ok"), "ok");
});

test("sanitizeTemplateHtml only keeps safe links", () => {
  assert.equal(sanitizeTemplateHtml('<a href="javascript:alert(1)">x</a>'), "<a>x</a>");
  assert.equal(sanitizeTemplateHtml('<a href=" JaVaScRiPt:alert(1)">x</a>'), "<a>x</a>");
  assert.equal(sanitizeTemplateHtml('<a href="data:text/html,x">x</a>'), "<a>x</a>");
  assert.equal(sanitizeTemplateHtml('<a href="https://jawhara.se" target="_blank">x</a>'), '<a href="https://jawhara.se">x</a>');
  assert.equal(sanitizeTemplateHtml("<a href='mailto:support@jawhara.se'>x</a>"), '<a href="mailto:support@jawhara.se">x</a>');
  assert.equal(sanitizeTemplateHtml('<a href="{{trackingUrl}}">x</a>'), '<a href="{{trackingUrl}}">x</a>');
  assert.equal(sanitizeTemplateHtml('<a href="https://x.se/&quot;onmouseover=&quot;">x</a>').includes("onmouseover=\""), false);
});

test("sanitizeTemplateHtml keeps simple formatting", () => {
  assert.equal(sanitizeTemplateHtml("<p><strong>a</strong> <em>b</em><br></p><ul><li>c</li></ul>"), "<p><strong>a</strong> <em>b</em><br/></p><ul><li>c</li></ul>");
  assert.equal(sanitizeTemplateHtml(null), "");
});

test("sanitizePlain strips tags and line breaks", () => {
  assert.equal(sanitizePlain("<b>Hej</b>\r\nSara"), "Hej Sara");
  assert.equal(sanitizePlain("x".repeat(400)).length, 300);
});
