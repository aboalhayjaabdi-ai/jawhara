import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleRpcMessage, TOOLS } from "@/lib/email/claude/mcp";
import { FRAKT_SERVER, FraktToolError, readEntries, stepForClaude } from "@/lib/fulfillment/tracking-mcp";

const ID = "0b0e4d6a-1111-4222-8333-944455556666";

test("freight connector: every tool has a handler in its route, none is shared with customer service", () => {
  const route = readFileSync("app/api/mcp/frakt/route.ts", "utf8");
  const names = FRAKT_SERVER.tools.map((t) => t.name);
  assert.deepEqual(names.sort(), ["orders_for_tracking", "preview_tracking", "save_tracking"]);
  for (const n of names) assert.match(route, new RegExp(`\\b${n}: `), `handler for ${n}`);
  const cs = new Set(TOOLS.map((t) => t.name));
  for (const n of names) assert.ok(!cs.has(n), `${n} must not be on the customer-service connector`);
  assert.doesNotMatch(readFileSync("app/api/mcp/route.ts", "utf8"), /save_tracking|item-tracking/);
});

test("freight connector: lists its own tools and server info", async () => {
  const handlers = { orders_for_tracking: async () => ({ ok: 1 }) };
  const init = await handleRpcMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, handlers, () => false, FRAKT_SERVER);
  assert.equal((init!.result as any).serverInfo.name, "jawhara-frakt");
  const list = await handleRpcMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, handlers, () => false, FRAKT_SERVER);
  assert.equal((list!.result as any).tools.length, 3);
  const bad = await handleRpcMessage(
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "save_tracking", arguments: {} } },
    { save_tracking: async (a) => readEntries(a.entries) },
    (e) => e instanceof FraktToolError,
    FRAKT_SERVER
  );
  assert.equal((bad!.result as any).isError, true);
  assert.match((bad!.result as any).content[0].text, /entries saknas/);
});

test("readEntries validates item ids and numbers", () => {
  assert.deepEqual(readEntries([{ item_id: ID, tracking_number: "ZS29441138299" }]), [{ orderItemId: ID, trackingNumber: "ZS29441138299" }]);
  assert.throws(() => readEntries([]), FraktToolError);
  assert.throws(() => readEntries([{ item_id: "#9010189", tracking_number: "ZS1" }]), /item_id/);
  assert.throws(() => readEntries([{ item_id: ID, tracking_number: " " }]), /tracking_number/);
});

test("steps are explained in Swedish for Claude", () => {
  const s = stepForClaude({ kind: "change_tracking", orderId: "o", orderNumber: "#9010189", fulfillmentId: "f", trackingNumber: "ZS2", previous: "ZS1", items: [{ orderItemId: ID, title: "Väska", variant: "Svart", quantity: 1 }], testOrder: false, outcome: "saved" });
  assert.equal(s.action, "numret ändras");
  assert.equal(s.previous_tracking_number, "ZS1");
  assert.equal(s.result, "sparad");
  assert.equal(s.products[0].item_id, ID);
});
