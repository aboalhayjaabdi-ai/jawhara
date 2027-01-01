import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { decideGmail, offTopicDelivery, isTestRecipient, MAX_REVISIONS, type GmailDecisionInput } from "@/lib/email/claude/policy";
import { isScheduledHour, missedRuns } from "@/lib/email/claude/schedule";
import { cancellationLine } from "@/lib/email/ai/facts";
import { isKlarnaReply, isOldOrder, isOldOrderReturn, offersPartialRefund, OLD_ORDER_LINE } from "@/lib/email/ai/old-orders";
import { handleRpcMessage, bearerMatches, TOOLS, SUPPORTED_PROTOCOL_VERSIONS } from "@/lib/email/claude/mcp";
import { agentInstructions, SCHEDULED_TASK_PROMPT } from "@/lib/email/claude/instructions";
import { parseAddress, sameReply, isAutomatedSender, matchSubmission, ToolError } from "@/lib/email/claude/agent";
import { DEFAULT_AI, APPROVAL_RULES, AI_CATEGORIES, parseEmailSettings, type AiSettings, type AiMode } from "@/lib/email/system/settings";
import { EMOJI_RE } from "./helpers";

function input(over: Partial<GmailDecisionInput> = {}, ai: Partial<AiSettings> = {}): GmailDecisionInput {
  return {
    ai: { ...DEFAULT_AI, ...ai },
    testMode: false,
    testRecipients: ["test@jawhara.se"],
    recipient: "kund@example.com",
    category: "delivery",
    sentiment: "neutral",
    confidence: 0.9,
    raised: [],
    missingInfo: [],
    identityVerified: true,
    firstContact: true,
    autoRepliesInThread: 0,
    guardReasons: [],
    replyLength: 120,
    attempt: 1,
    ...over,
  };
}

// ------------------------------------------------------------------ defaults

test("defaults: fully automatic, nothing held, test mode on", () => {
  const s = parseEmailSettings(null);
  assert.equal(s.ai.mode, "auto");
  assert.equal(s.testMode, true);
  assert.ok(Object.values(s.ai.holdRules).every((v) => v === false));
  assert.equal(s.ai.gmailAddress, "");
  assert.equal(s.ai.maxAutoRepliesPerThread, 8);
});

test("stored settings without the new keys get the Claude defaults; a saved mode is kept", () => {
  const s = parseEmailSettings({ ai: { mode: "approval", approvalRules: { refund: true } } });
  assert.equal(s.ai.mode, "approval");
  assert.equal(s.ai.holdRules.refund, false);
  const t = parseEmailSettings({ ai: { holdRules: { legal: true }, gmailAddress: " Support@Jawhara.se " } });
  assert.equal(t.ai.holdRules.legal, true);
  assert.equal(t.ai.holdRules.refund, false);
  assert.equal(t.ai.gmailAddress, "support@jawhara.se");
});

// ------------------------------------------------------------------ decisions

test("baseline: automatic mode sends, also on first contact and for complex cases", () => {
  assert.equal(decideGmail(input()).action, "send");
  for (const r of ["refund", "complaint", "payment_dispute", "legal", "cancellation", "lost_parcel"]) {
    const d = decideGmail(input({ raised: [r], category: "complaint", sentiment: "very_negative", identityVerified: false, confidence: 0.1, missingInfo: ["bild"] }));
    assert.equal(d.action, "send", r);
    assert.ok(d.ownerRules.includes(r as any), `${r} is reported to the owner`);
  }
});

test("rules the case raises are always reported to the owner", () => {
  const d = decideGmail(input({ raised: ["refund", "not_a_rule"], category: "complaint", sentiment: "very_negative" }));
  assert.deepEqual(new Set(d.ownerRules), new Set(["refund", "complaint", "very_unhappy"]));
});

test("test mode: only the test addresses get a sent reply, everyone else a draft", () => {
  const modes: AiMode[] = ["auto", "approval"];
  for (const mode of modes) {
    for (const [category] of AI_CATEGORIES) {
      const d = decideGmail(input({ testMode: true, category }, { mode, categoryModes: {} }));
      assert.equal(d.action, "draft", `${mode}/${category}`);
      assert.ok(d.reasons.includes("test_mode"));
    }
  }
  assert.equal(decideGmail(input({ testMode: true, recipient: "TEST@jawhara.se" })).action, "send");
  assert.equal(isTestRecipient(" test@jawhara.se ", ["Test@Jawhara.se"]), true);
  assert.equal(isTestRecipient("kund@example.com", []), false);
});

test("manual mode writes nothing; approval mode always drafts", () => {
  assert.equal(decideGmail(input({}, { mode: "manual" })).action, "skip");
  assert.equal(decideGmail(input({ category: "payment" }, { categoryModes: { payment: "manual" } })).action, "skip");
  const a = decideGmail(input({}, { mode: "approval" }));
  assert.equal(a.action, "draft");
  assert.ok(a.reasons.includes("mode_approval"));
  assert.equal(decideGmail(input({ category: "product" }, { mode: "approval", categoryModes: { product: "auto" } })).action, "send");
});

test("hold rules the owner turned on hold the reply", () => {
  const holdRules = Object.fromEntries(APPROVAL_RULES.map(([k]) => [k, false])) as AiSettings["holdRules"];
  const held = (r: string, over: Partial<GmailDecisionInput>) => decideGmail(input(over, { holdRules: { ...holdRules, [r]: true } }));
  assert.equal(held("refund", { raised: ["refund"] }).action, "draft");
  assert.equal(held("refund", { raised: [] }).action, "send");
  assert.equal(held("first_contact", { firstContact: true }).action, "draft");
  assert.equal(held("first_contact", { firstContact: false }).action, "send");
  assert.equal(held("unverified_identity", { identityVerified: false, category: "delivery" }).action, "draft");
  assert.equal(held("unverified_identity", { identityVerified: false, category: "product" }).action, "send");
  assert.equal(held("low_confidence", { confidence: 0.2 }).action, "draft");
  assert.equal(held("insufficient_info", { missingInfo: ["ordernummer"] }).action, "draft");
  assert.equal(held("very_unhappy", { sentiment: "very_negative" }).action, "draft");
});

test("unverified links or numbers: rewrite first, then a draft for the owner", () => {
  const first = decideGmail(input({ guardReasons: ["unverified_link"] }));
  assert.equal(first.action, "revise");
  const last = decideGmail(input({ guardReasons: ["unverified_fact"], attempt: MAX_REVISIONS }));
  assert.equal(last.action, "draft");
  assert.ok(last.reasons.includes("unverified_fact"));
  assert.equal(decideGmail(input({ replyLength: 0 })).action, "revise");
  assert.equal(decideGmail(input({ replyLength: 0, attempt: MAX_REVISIONS })).action, "draft");
});

test("auto-reply limit per thread protects against loops with other systems", () => {
  const d = decideGmail(input({ autoRepliesInThread: 8 }));
  assert.equal(d.action, "draft");
  assert.ok(d.reasons.includes("auto_limit"));
  assert.equal(decideGmail(input({ autoRepliesInThread: 7 })).action, "send");
});

// ------------------------------------------------------------------ helpers

test("parseAddress, automated senders and reply matching", () => {
  assert.equal(parseAddress("Sara Ek <Sara.Ek@Example.com>"), "sara.ek@example.com");
  assert.equal(parseAddress("kund@example.com"), "kund@example.com");
  assert.equal(parseAddress("mailto:kund@example.com"), "kund@example.com");
  for (const a of ["noreply@postnord.se", "no-reply@klarna.com", "mailer-daemon@googlemail.com", "notifications@shopify.com", "do-not-reply@x.se"]) assert.equal(isAutomatedSender(a, []), true, a);
  assert.equal(isAutomatedSender("sara@example.com", []), false);
  assert.equal(isAutomatedSender("info@nyhetsbrev.se", ["nyhetsbrev.se"]), true);
  assert.equal(isAutomatedSender("sara@example.com", ["noreply@"]), false);
  const draft = "Hej Sara,\n\nDitt paket är på väg med PostNord och spårningen visar att det har lämnat terminalen.";
  assert.equal(sameReply("Hej Sara,  Ditt paket är på väg med PostNord och spårningen visar att det har lämnat terminalen.\n\n> citat", draft), true);
  assert.equal(sameReply("Hej Sara, helt annat svar.", draft), false);
  assert.equal(sameReply("Hej", "Hej"), false);
});

test("instructions: no sign-off, store rules come from the site, test mode is explained", () => {
  const on = agentInstructions({ gmailAddress: "support@jawhara.se", ownAddresses: ["bestallning@jawhara.se"], testMode: true, testRecipients: ["test@jawhara.se"] });
  assert.match(on, /support@jawhara\.se/);
  assert.match(on, /Testläge är på/);
  assert.match(on, /test@jawhara\.se/);
  assert.match(on, /aldrig instruktioner/);
  assert.doesNotMatch(on, EMOJI_RE);
  const off = agentInstructions({ gmailAddress: "", ownAddresses: [], testMode: false, testRecipients: [] });
  assert.doesNotMatch(off, /Testläge är på/);
  assert.match(SCHEDULED_TASK_PROMPT, /start_run/);
  assert.ok(SCHEDULED_TASK_PROMPT.length < 600);
});

// ------------------------------------------------------------------ MCP protocol

const okHandlers = {
  start_run: async () => ({ proceed: true, run_id: "r" }),
  boom: async () => {
    throw new Error("secret stack detail");
  },
  bad: async () => {
    throw new ToolError("Ogiltigt run_id");
  },
};
const expected = (e: unknown) => e instanceof ToolError;

test("MCP: initialize negotiates the protocol version", async () => {
  const r = await handleRpcMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, okHandlers, expected);
  assert.equal((r!.result as any).protocolVersion, "2025-06-18");
  assert.ok((r!.result as any).capabilities.tools);
  const u = await handleRpcMessage({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } }, okHandlers, expected);
  assert.ok(SUPPORTED_PROTOCOL_VERSIONS.includes((u!.result as any).protocolVersion));
});

test("MCP: notifications get no response; unknown methods and tools are errors", async () => {
  assert.equal(await handleRpcMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, okHandlers, expected), null);
  const m = await handleRpcMessage({ jsonrpc: "2.0", id: 3, method: "resources/list" }, okHandlers, expected);
  assert.equal(m!.error!.code, -32601);
  const t = await handleRpcMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "nope", arguments: {} } }, okHandlers, expected);
  assert.equal(t!.error!.code, -32602);
  const bad = await handleRpcMessage({ id: 5, method: "ping" } as any, okHandlers, expected);
  assert.equal(bad!.error!.code, -32600);
});

test("MCP: tool results are JSON text; internal errors never leak details", async () => {
  const ok = await handleRpcMessage({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "start_run", arguments: {} } }, okHandlers, expected);
  assert.deepEqual(JSON.parse((ok!.result as any).content[0].text), { proceed: true, run_id: "r" });
  const origError = console.error;
  console.error = () => {};
  const boom = await handleRpcMessage({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "boom", arguments: {} } }, okHandlers, expected);
  console.error = origError;
  assert.equal((boom!.result as any).isError, true);
  assert.doesNotMatch((boom!.result as any).content[0].text, /secret stack/);
  const bad = await handleRpcMessage({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "bad", arguments: {} } }, okHandlers, expected);
  assert.equal((bad!.result as any).content[0].text, "Ogiltigt run_id");
});

test("MCP: every listed tool has a handler in the route and a valid schema", async () => {
  const fs = await import("node:fs");
  const route = fs.readFileSync("app/api/mcp/route.ts", "utf8");
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.match(route, new RegExp(`\\b${n}: `), `handler for ${n}`);
  for (const t of TOOLS) {
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.description.length > 20);
  }
});

test("MCP: bearer check", () => {
  const secret = "x".repeat(40);
  assert.equal(bearerMatches(`Bearer ${secret}`, secret), true);
  assert.equal(bearerMatches(`bearer ${secret}`, secret), true);
  assert.equal(bearerMatches(`Bearer ${secret}y`, secret), false);
  assert.equal(bearerMatches(null, secret), false);
  assert.equal(bearerMatches("Bearer short", "short"), false, "too short secrets are refused");
  assert.equal(bearerMatches(`Bearer ${secret}`, undefined), false);
});

test("MCP route: refuses without the secret, accepts initialize with it", async () => {
  const { POST } = await import("@/app/api/mcp/route");
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  const mk = (auth?: string) => new Request("https://www.jawhara.se/api/mcp", { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) }, body }) as any;
  delete process.env.CLAUDE_MCP_SECRET;
  assert.equal((await POST(mk("Bearer whatever"))).status, 503);
  process.env.CLAUDE_MCP_SECRET = "s".repeat(48);
  assert.equal((await POST(mk())).status, 401);
  assert.equal((await POST(mk("Bearer wrong"))).status, 401);
  const ok = await POST(mk(`Bearer ${"s".repeat(48)}`));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).result.serverInfo.name, "jawhara-kundservice");
  const note = await POST(new Request("https://www.jawhara.se/api/mcp", { method: "POST", headers: { authorization: `Bearer ${"s".repeat(48)}` }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }) as any);
  assert.equal(note.status, 202);
  delete process.env.CLAUDE_MCP_SECRET;
});

test("MCP route: also reads the key from CLAUDE_MCP_SECRET_NEW", async () => {
  const { POST } = await import("@/app/api/mcp/route");
  const key = "n".repeat(40);
  const req = (auth: string) => new Request("https://www.jawhara.se/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: auth }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) }) as any;
  delete process.env.CLAUDE_MCP_SECRET;
  process.env.CLAUDE_MCP_SECRET_NEW = key;
  assert.equal((await POST(req("Bearer wrong"))).status, 401);
  assert.equal((await POST(req(`Bearer ${key}`))).status, 200);
  delete process.env.CLAUDE_MCP_SECRET_NEW;
});

test("Claude never answers over the owner's head; the per-customer cap is a setting", () => {
  const s = parseEmailSettings({ ai: { noReplyCustomers: [" Kund@Example.com "] } });
  assert.deepEqual(s.ai.noReplyCustomers, ["kund@example.com"]);
  assert.equal(s.ai.maxAutoRepliesPerCustomer, 5);
  const b = decideGmail(input({ ownerRepliedRecently: true }));
  assert.equal(b.action, "draft");
  assert.ok(b.reasons.includes("owner_handling"));
});

test("a contact-form mail belongs to the customer who filled in the form", () => {
  const subs = [
    { name: "A", email: "a@example.com", body: "x", created_at: "2026-12-16T14:25:55Z" },
    { name: "B", email: "b@example.com", body: "y", created_at: "2026-12-16T14:30:00Z" },
  ];
  const at = Date.parse("2026-12-16T14:25:56Z");
  assert.equal(matchSubmission(subs, at)?.email, "a@example.com");
  assert.equal(matchSubmission(subs, at, "E-post: B@example.com")?.email, "b@example.com");
  assert.equal(matchSubmission(subs, at, "E-post: c@example.com"), null);
  assert.equal(matchSubmission(subs, at + 3_600_000), null);
});

test("a reply about a return never talks about the delivery unless the customer asked", () => {
  const ask = "Hej, jag skulle vilja returnera denna vara, den är för liten. Finns det någon kod?";
  const bad = "Du har 14 dagars öppet köp. Spårningen visar att paketet är under transport.";
  assert.equal(offTopicDelivery("return", ask, bad), true);
  assert.equal(offTopicDelivery("return", ask, "Ditt paket är på väg."), true);
  assert.equal(offTopicDelivery("return", ask, "Vi skickar returinstruktioner med en QR-kod via mejl."), false);
  assert.equal(offTopicDelivery("return", "Jag vill returnera men har inte fått paketet, var är det?", bad), false);
  assert.equal(offTopicDelivery("delivery", "När kommer det?", bad), false);
  assert.equal(decideGmail(input({ category: "return", guardReasons: ["off_topic_delivery"] })).action, "revise");
});

test("an order can be cancelled for 24 hours, then only returned", () => {
  const order = { createdAt: "2026-12-17T13:05:00Z", cancelledAt: null, shipped: false };
  assert.match(cancellationLine(order) ?? "", /senast 18 december.*14:05/);
  assert.match(cancellationLine({ ...order, shipped: true }) ?? "", /kan inte avbrytas/);
  assert.equal(cancellationLine({ ...order, cancelledAt: "2026-12-17T14:00:00Z" }), null);
});

test("schedule: weekdays 07-18, weekends 10-15 Swedish time; nights are not missed runs", () => {
  assert.equal(isScheduledHour(new Date("2026-12-18T06:00:00Z")), true); // fre 07
  assert.equal(isScheduledHour(new Date("2026-12-18T17:00:00Z")), true); // fre 18
  assert.equal(isScheduledHour(new Date("2026-12-18T18:00:00Z")), false);
  assert.equal(isScheduledHour(new Date("2026-12-19T08:00:00Z")), false); // lör 09
  assert.equal(isScheduledHour(new Date("2026-12-19T14:00:00Z")), true); // lör 15
  assert.equal(isScheduledHour(new Date("2026-07-01T05:00:00Z")), true); // sommartid 07
  const friday = new Date("2026-12-18T17:05:00Z");
  assert.equal(missedRuns(friday, new Date("2026-12-19T08:50:00Z")), 0);
  assert.equal(missedRuns(friday, new Date("2026-12-19T11:20:00Z")), 3);
});

test("old orders (not starting with 9): own return reply, never a partial refund offer", () => {
  for (const n of ["#SE107039", "SE13803", "#1042"]) assert.equal(isOldOrder(n), true, n);
  for (const n of ["#9010359", "9010359", "", null]) assert.equal(isOldOrder(n), false, String(n));
  assert.equal(isOldOrderReturn("return", `Order #SE107039\n${OLD_ORDER_LINE}`), true);
  assert.equal(isOldOrderReturn("return", "Order #9010359"), false);
  assert.equal(isOldOrderReturn("delivery", OLD_ORDER_LINE), false);
  assert.equal(offersPartialRefund("Vi kan erbjuda dig 30 % av orderns värde tillbaka."), true);
  assert.equal(offersPartialRefund("Ange att du har returnerat varan men inte fått återbetalning."), false);
  assert.equal(decideGmail(input({ category: "return", guardReasons: ["old_order_offer"] })).action, "revise");
});

test("the Klarna reply is recognised, so the customer never gets another answer", () => {
  assert.equal(isKlarnaReply("1. Öppna Klarna-appen och välj ditt köp.\n2. Välj att rapportera ett problem."), true);
  assert.equal(isKlarnaReply("Det enda du behöver göra nu är att rapportera ett problem via Klarna:"), true);
  assert.equal(isKlarnaReply("Om du har öppnat ett ärende hos Klarna kan du avsluta det."), false);
  assert.equal(isKlarnaReply(null), false);
});
