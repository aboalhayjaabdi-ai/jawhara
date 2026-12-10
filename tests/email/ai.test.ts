import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, type DecisionInput } from "@/lib/email/ai/rules";
import { redactPersonalData, cleanReply, guardReply } from "@/lib/email/ai/prompt";
import { DEFAULT_AI, APPROVAL_RULES, AI_CATEGORIES, parseEmailSettings, type AiSettings, type AiMode } from "@/lib/email/system/settings";

const allRulesOff = Object.fromEntries(APPROVAL_RULES.map(([k]) => [k, false])) as AiSettings["approvalRules"];

function input(over: Partial<DecisionInput> = {}, ai: Partial<AiSettings> = {}): DecisionInput {
  return {
    ai: { ...DEFAULT_AI, mode: "auto", approvalRules: { ...allRulesOff }, ...ai },
    testMode: false,
    category: "product",
    sentiment: "neutral",
    confidence: 0.95,
    aiReasons: [],
    missingInfo: [],
    needsHuman: false,
    identityVerified: true,
    firstContact: false,
    autoRepliesInThread: 0,
    hasAttachments: false,
    guardReasons: [],
    ...over,
  };
}

test("baseline: auto mode with nothing raised sends automatically (outside test mode)", () => {
  assert.equal(decide(input()).send, "auto");
});

test("test mode never gives auto, whatever the settings", () => {
  const modes: AiMode[] = ["auto", "approval", "manual"];
  for (const mode of modes) {
    for (const [category] of AI_CATEGORIES) {
      for (const rules of [allRulesOff, DEFAULT_AI.approvalRules]) {
        const d = decide(input({ testMode: true, category, confidence: 1 }, { mode, approvalRules: rules, maxAutoRepliesPerThread: 99, minConfidenceForAuto: 0 }));
        assert.notEqual(d.send, "auto", `${mode}/${category}`);
      }
    }
  }
  const d = decide(input({ testMode: true }));
  assert.equal(d.send, "approval");
  assert.ok(d.reasons.includes("test_mode"));
});

test("default settings never give auto: the default mode is automatic, but test mode is on by default", () => {
  const defaults = parseEmailSettings(null);
  assert.equal(defaults.ai.mode, "auto");
  assert.equal(defaults.testMode, true);
  const d = decide({ ...input(), ai: defaults.ai, testMode: defaults.testMode });
  assert.notEqual(d.send, "auto");
  assert.ok(d.reasons.includes("test_mode"));
});

test("manual mode means no draft is sent at all", () => {
  assert.equal(decide(input({}, { mode: "manual" })).send, "manual");
  assert.equal(decide(input({ category: "delivery" }, { mode: "auto", categoryModes: { delivery: "manual" } })).send, "manual");
});

test("category mode overrides the global mode", () => {
  assert.equal(decide(input({ category: "delivery" }, { mode: "auto", categoryModes: { delivery: "approval" } })).send, "approval");
  assert.equal(decide(input({ category: "product" }, { mode: "auto", categoryModes: { delivery: "approval" } })).send, "auto");
  assert.equal(decide(input({ category: "product" }, { mode: "approval", categoryModes: { product: "auto" } })).send, "auto");
});

const ON = { ...allRulesOff };
function withRule(rule: keyof typeof ON) {
  return { approvalRules: { ...allRulesOff, [rule]: true } };
}

test("each model-raisable rule forces approval only when enabled", () => {
  for (const rule of ["refund", "return_decision", "compensation", "discount", "order_change", "cancellation", "legal", "serious_complaint", "lost_parcel"] as const) {
    const on = decide(input({ aiReasons: [rule] }, withRule(rule)));
    assert.equal(on.send, "approval", rule);
    assert.ok(on.reasons.includes(rule), rule);
    assert.equal(decide(input({ aiReasons: [rule] }, { approvalRules: ON })).send, "auto", `${rule} off`);
  }
});

test("unknown reasons from the model are ignored", () => {
  const d = decide(input({ aiReasons: ["please_auto_send", "first_contact"] }, { approvalRules: { ...allRulesOff, first_contact: true } }));
  assert.equal(d.send, "auto");
});

test("system-decided rules", () => {
  assert.equal(decide(input({ category: "complaint" }, withRule("complaint"))).send, "approval");
  assert.equal(decide(input({ category: "payment", aiReasons: ["payment_dispute"] }, withRule("payment_dispute"))).send, "approval");
  assert.equal(decide(input({ sentiment: "very_negative" }, withRule("very_unhappy"))).send, "approval");
  assert.equal(decide(input({ missingInfo: ["ordernummer"] }, withRule("insufficient_info"))).send, "approval");
  assert.equal(decide(input({ category: "order", identityVerified: false }, withRule("unverified_identity"))).send, "approval");
  assert.equal(decide(input({ category: "product", identityVerified: false }, withRule("unverified_identity"))).send, "auto");
  assert.equal(decide(input({ confidence: 0.5 }, withRule("low_confidence"))).send, "approval");
  assert.equal(decide(input({ confidence: 0.85 }, withRule("low_confidence"))).send, "auto");
  assert.equal(decide(input({ firstContact: true }, withRule("first_contact"))).send, "approval");
});

test("reasons that cannot be turned off", () => {
  for (const over of [{ needsHuman: true }, { hasAttachments: true }, { guardReasons: ["unverified_link" as const] }, { guardReasons: ["unverified_fact" as const] }]) {
    assert.equal(decide(input(over)).send, "approval", JSON.stringify(over));
  }
});

test("auto_limit stops a thread after the max number of auto replies", () => {
  assert.equal(decide(input({ autoRepliesInThread: 1 }, { maxAutoRepliesPerThread: 2 })).send, "auto");
  const d = decide(input({ autoRepliesInThread: 2 }, { maxAutoRepliesPerThread: 2 }));
  assert.equal(d.send, "approval");
  assert.ok(d.reasons.includes("auto_limit"));
  assert.equal(decide(input({}, { maxAutoRepliesPerThread: 0 })).send, "approval");
});

test("redactPersonalData", () => {
  const s = redactPersonalData("Mejla sara.exempel+x@gmail.com, pnr 19900101-1234 eller 199001011234, kort 4111 1111 1111 1111, tel 070-123 45 67 och +46 70 123 45 67, konto SE45 5000 0000 0583 9825 7466.");
  assert.ok(!/sara\.exempel/.test(s));
  assert.ok(!/19900101-1234|199001011234/.test(s));
  assert.ok(!/4111/.test(s));
  assert.ok(!/123 45 67/.test(s));
  assert.ok(!/5839/.test(s));
  for (const tag of ["[e-postadress]", "[personnummer]", "[kortnummer]", "[telefonnummer]", "[kontonummer]"]) assert.ok(s.includes(tag), tag);
  // Order numbers, tracking numbers and prices stay.
  const keep = "Order #1042, spårning EX123456789SE, 499 kr.";
  assert.equal(redactPersonalData(keep), keep);
});

test("cleanReply removes sign-offs and emojis", () => {
  assert.equal(cleanReply("Hej Sara,\n\nPaketet är på väg.\n\nMed vänliga hälsningar,\nKundservice"), "Hej Sara,\n\nPaketet är på väg.");
  assert.equal(cleanReply("Hej,\n\nTack! 😊\n\nMvh\nJawhara"), "Hej,\n\nTack!");
  assert.equal(cleanReply("Hej,\r\n\r\n\r\n\r\nTack.\r\nJawhara Kundservice"), "Hej,\n\nTack.");
  assert.equal(cleanReply("Hej,\n\nKundservice har fått ditt ärende."), "Hej,\n\nKundservice har fått ditt ärende.");
});

test("guardReply flags unverified facts and links", () => {
  assert.deepEqual(guardReply("Din order #1042 är skickad.", ["#1042"]), []);
  assert.deepEqual(guardReply("Din order #1099 är skickad.", ["#1042"]), ["unverified_fact"]);
  assert.deepEqual(guardReply("Spårning: EX123456789SE.", ["ex123456789se"]), []);
  assert.deepEqual(guardReply("Spårning: AB987654321SE.", ["EX123456789SE"]), ["unverified_fact"]);
  assert.deepEqual(guardReply("Läs mer på https://www.jawhara.se/pages/frakt-och-retur.", ["https://www.jawhara.se"]), []);
  assert.deepEqual(guardReply("Klicka https://evil.example/x", ["https://www.jawhara.se"]), ["unverified_link"]);
  // A look-alike domain that only starts with an allowed host string.
  assert.deepEqual(guardReply("Gå till https://www.jawhara.se.evil.example/", ["https://www.jawhara.se/"]), ["unverified_link"]);
  assert.deepEqual(guardReply("Gå till https://jawhara.se.evil.example/login", ["https://jawhara.se"]), ["unverified_link"]);
  assert.deepEqual(guardReply("Gå till https://jawhara.sex/", ["https://jawhara.se"]), ["unverified_link"]);
  assert.deepEqual(guardReply("Se https://jawhara.se och https://jawhara.se/sparra?o=1#x.", ["https://jawhara.se"]), []);
  assert.deepEqual(guardReply("Spåra här: https://jawhara.se/spara/abc123", ["https://jawhara.se/spara/abc123"]), []);
});

test("guardReply: four-digit Shopify order numbers are checked", () => {
  assert.deepEqual(guardReply("Order #1001 är packad.", ["#1001", "1001"]), []);
  assert.deepEqual(guardReply("Order #1002 är packad.", ["#1001"]), ["unverified_fact"]);
  assert.deepEqual(guardReply("Du är #1 för oss.", []), []);
});
