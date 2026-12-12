import { NextRequest, NextResponse } from "next/server";
import { bearerMatches, handleRpcMessage, type JsonRpcRequest, type ToolHandler } from "@/lib/email/claude/mcp";
import { mcpSecret } from "@/lib/email/claude/secret";
import { FRAKT_SERVER, FraktToolError, readEntries, stepForClaude } from "@/lib/fulfillment/tracking-mcp";
import { listOrdersForTracking, previewItemTracking, saveItemTracking } from "@/lib/fulfillment/item-tracking";
import { stockholmDate, addDays } from "@/lib/stockholm-time";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Jawhara's freight connector for Claude: the owner writes tracking numbers to Claude and Claude
 * puts them under the right products (lib/fulfillment/tracking-mcp.ts). Stateless MCP over
 * Streamable HTTP with JSON responses, same protocol code and the same key as the customer-service
 * connector (Authorization: Bearer CLAUDE_MCP_SECRET), but its own URL and tools: added in Claude as
 * a separate connector, so the scheduled customer-service task never gets these tools.
 */

const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

const handlers: Record<string, ToolHandler> = {
  orders_for_tracking: async (a) => {
    const orderNumbers = Array.isArray(a.order_numbers) ? a.order_numbers.filter((n: unknown): n is string => typeof n === "string").slice(0, 200) : [];
    let from = isDate(a.from) ? a.from : undefined;
    let to = isDate(a.to) ? a.to : undefined;
    if (!orderNumbers.length) {
      to = to ?? stockholmDate();
      from = from ?? addDays(to, -13);
      if (from > to) [from, to] = [to, from];
      if (addDays(from, 92) < to) throw new FraktToolError("Perioden får vara högst 3 månader. Dela upp den.");
    }
    const show = a.show === "all" ? "all" : "missing";
    const res = await listOrdersForTracking({ from, to, orderNumbers, show });
    return {
      ...(orderNumbers.length ? { order_numbers: orderNumbers } : { period: { from, to }, show }),
      order_count: res.orders.length,
      ...(res.truncated ? { note: "Fler ordrar finns: välj en kortare period." } : {}),
      ...(res.notFound.length ? { not_found: res.notFound } : {}),
      orders: res.orders.map((o) => ({
        order_number: o.orderNumber,
        placed_at: o.createdAt,
        recipient: o.recipient,
        country: o.country,
        ...(o.testOrder ? { test_order: true } : {}),
        ...(o.blocked ? { blocked: { cancelled: "avbruten", hidden: "borttagen från listan", unpaid: "inte betald" }[o.blocked] } : {}),
        products: o.items.map((i) => ({
          item_id: i.id,
          title: i.title,
          variant: i.variant,
          quantity: i.quantity,
          tracking_numbers: i.tracking.map((t) => t.trackingNumber).filter(Boolean),
          ...(i.tracking.some((t) => !t.trackingNumber) ? { shipped_without_number: true } : {}),
          ...(i.refunded >= i.quantity ? { refunded: true } : {}),
          needs_tracking: i.needsTracking,
        })),
      })),
    };
  },
  preview_tracking: async (a) => {
    const steps = await previewItemTracking(readEntries(a.entries));
    return { steps: steps.map(stepForClaude), will_save: steps.filter((s) => s.kind !== "error" && s.kind !== "unchanged").length };
  },
  save_tracking: async (a) => {
    const steps = await saveItemTracking(readEntries(a.entries), { source: "admin", actorId: null, auditAction: "claude.create_fulfillment" });
    return {
      saved: steps.filter((s) => s.outcome === "saved" || s.outcome === "pending").length,
      failed: steps.filter((s) => s.outcome === "failed").length,
      steps: steps.map(stepForClaude),
    };
  },
};

const isExpected = (e: unknown) => e instanceof FraktToolError;

export async function POST(req: NextRequest) {
  if (!mcpSecret()) return NextResponse.json({ error: "Kopplingen är inte aktiverad (CLAUDE_MCP_SECRET saknas)" }, { status: 503 });
  if (!bearerMatches(req.headers.get("authorization"), mcpSecret())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as JsonRpcRequest[];
  if (!messages.length || messages.length > 20) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }, { status: 400 });
  const responses = [];
  for (const m of messages) {
    const r = await handleRpcMessage(m, handlers, isExpected, FRAKT_SERVER);
    if (r) responses.push(r);
  }
  if (!responses.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(batch ? responses : responses[0], { headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
