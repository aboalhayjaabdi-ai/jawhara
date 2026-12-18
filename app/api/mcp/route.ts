import { NextRequest, NextResponse } from "next/server";
import { bearerMatches, handleRpcMessage, type JsonRpcRequest, type ToolHandler } from "@/lib/email/claude/mcp";
import { mcpSecret } from "@/lib/email/claude/secret";
import {
  ToolError,
  confirmReply,
  finishRun,
  orderDetails,
  prepareThread,
  productInfo,
  reportProblem,
  skipThread,
  startApprovedSend,
  startRun,
  submitReply,
  triageThreads,
} from "@/lib/email/claude/agent";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * Jawhara's customer-service connector for Claude (custom connector in the owner's Claude account,
 * used by the scheduled task). Stateless MCP over Streamable HTTP with JSON responses.
 * Authorization: Bearer CLAUDE_MCP_SECRET (the "API key" given when adding the connector).
 */

const handlers: Record<string, ToolHandler> = {
  start_run: () => startRun(),
  triage_threads: (a) => triageThreads(a.run_id, a.threads),
  prepare_thread: (a) => prepareThread(a.run_id, a.thread_id, a.messages, a.mirror_only === true),
  order_details: (a) => orderDetails(a.run_id, a.thread_id, a.order_number),
  product_info: (a) => productInfo(a.run_id, a.query),
  submit_reply: (a) => submitReply(a.run_id, a),
  confirm_reply: (a) => confirmReply(a.run_id, a),
  start_approved_send: (a) => startApprovedSend(a.run_id, a.draft_id),
  skip_thread: (a) => skipThread(a.run_id, a.thread_id, a.latest_message_id, a.reason, a.needs_owner === true),
  report_problem: (a) => reportProblem(a.run_id, a.message),
  finish_run: (a) => finishRun(a.run_id, a),
};

const isExpected = (e: unknown) => e instanceof ToolError;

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
    const r = await handleRpcMessage(m, handlers, isExpected);
    if (r) responses.push(r);
  }
  if (!responses.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(batch ? responses : responses[0], { headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  // No server-initiated stream: this server only answers requests.
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
