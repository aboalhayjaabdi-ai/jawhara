import { NextRequest, NextResponse, after } from "next/server";
import crypto from "crypto";
import { ingestInbound, type InboundEmail } from "@/lib/email/inbox/ingest";
import { handleInboundForAi } from "@/lib/email/ai/pipeline";
import { logIntegrationError } from "@/lib/monitoring/log-integration-error";

export const maxDuration = 60;

/**
 * Provider-neutral inbound endpoint (e.g. a Google Apps Script or another forwarder that POSTs
 * JSON). Authorization: Bearer INBOUND_EMAIL_SECRET. Body:
 * { from, fromName?, to?, cc?, subject, text?, html?, messageId?, inReplyTo?, references?,
 *   headers?, attachments?: [{ filename, contentType, contentBase64 }] }
 */
export async function POST(req: NextRequest) {
  const secret = process.env.INBOUND_EMAIL_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  const expected = secret ? `Bearer ${secret}` : null;
  if (!expected || auth.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(expected))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as any;
  if (!body?.from || typeof body.subject !== "string") return NextResponse.json({ error: "from and subject are required" }, { status: 400 });
  const email: InboundEmail = {
    from: String(body.from),
    fromName: body.fromName ?? null,
    to: Array.isArray(body.to) ? body.to.map(String) : body.to ? [String(body.to)] : [],
    cc: Array.isArray(body.cc) ? body.cc.map(String) : [],
    subject: String(body.subject).slice(0, 500),
    text: typeof body.text === "string" ? body.text : null,
    html: typeof body.html === "string" ? body.html : null,
    messageId: body.messageId ?? null,
    inReplyTo: body.inReplyTo ?? null,
    references: body.references ?? null,
    headers: body.headers && typeof body.headers === "object" ? body.headers : {},
    attachments: Array.isArray(body.attachments)
      ? body.attachments.slice(0, 10).map((a: any) => ({ filename: String(a.filename ?? "bilaga"), contentType: String(a.contentType ?? "application/octet-stream"), content: a.contentBase64 ? Buffer.from(String(a.contentBase64), "base64") : null }))
      : [],
    source: "email",
  };
  try {
    const result = await ingestInbound(email);
    if (result.status === "stored" && !result.isAutoReply && result.conversationId && result.messageId) {
      const { conversationId, messageId } = result;
      after(() => handleInboundForAi(conversationId, messageId).catch((e) => logIntegrationError("email", `AI draft: ${(e as Error).message}`)));
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = (err as Error)?.message ?? String(err);
    await logIntegrationError("email", `inbound: ${message}`);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
