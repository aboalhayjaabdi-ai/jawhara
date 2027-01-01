import { NextRequest, NextResponse, after } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { verifySvixSignature, fetchResendReceived } from "@/lib/email/inbox/resend-inbound";
import { ingestInbound } from "@/lib/email/inbox/ingest";
import { handleInboundForAi } from "@/lib/email/ai/pipeline";
import { suppress } from "@/lib/email/system/suppressions";
import { notify } from "@/lib/email/system/notifications";
import { logIntegrationError } from "@/lib/monitoring/log-integration-error";

export const maxDuration = 60;

/**
 * Resend webhooks (signed with Svix, RESEND_WEBHOOK_SECRET):
 *  - email.received: a customer e-mail arrived on the inbound domain -> stored in the inbox
 *    (content fetched from Resend's API; the webhook itself carries only metadata), then the AI
 *    drafts a reply in the background if that is switched on.
 *  - email.sent/delivered/delivery_delayed/bounced/complained/opened/clicked: delivery status of
 *    e-mails we sent. Hard bounces and spam complaints stop all further e-mail to that address.
 * Each event is stored once (svix-id), so Resend's retries are harmless.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  const ok = verifySvixSignature(
    raw,
    { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") },
    process.env.RESEND_WEBHOOK_SECRET
  );
  if (!ok) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const type = String(event?.type ?? "");
  const data = event?.data ?? {};
  const providerId: string | null = data.email_id ?? data.id ?? null;
  const svixId = req.headers.get("svix-id");

  const { data: msg } = providerId && type !== "email.received" ? await supabaseService.from("email_messages").select("id, open_count, click_count, opened_at, clicked_at, to_email, subject").eq("provider_id", providerId).maybeSingle() : { data: null as any };
  const { error: dupError } = await supabaseService
    .from("email_events")
    .insert({ svix_id: svixId, type, provider_id: providerId, message_id: msg?.id ?? null, payload: type === "email.received" ? { ...data, html: undefined, text: undefined } : data });
  if (dupError && /duplicate key/i.test(dupError.message)) return NextResponse.json({ ok: true, duplicate: true });

  try {
    if (type === "email.received") {
      if (!providerId) return NextResponse.json({ error: "missing email_id" }, { status: 400 });
      const inbound = await fetchResendReceived(providerId);
      const result = await ingestInbound(inbound);
      if (result.status === "stored" && !result.isAutoReply && result.conversationId && result.messageId) {
        const { conversationId, messageId } = result;
        after(() => handleInboundForAi(conversationId, messageId).catch((e) => logIntegrationError("email", `AI draft: ${(e as Error).message}`)));
      }
      return NextResponse.json({ ok: true, result: result.status });
    }
    if (!msg) return NextResponse.json({ ok: true, unknownMessage: true });
    const at = event.created_at ?? new Date().toISOString();
    const patch: Record<string, unknown> = {};
    switch (type) {
      case "email.delivered":
        patch.status = "delivered";
        patch.delivered_at = at;
        break;
      case "email.delivery_delayed":
        patch.status = "delivery_delayed";
        break;
      case "email.bounced": {
        patch.status = "bounced";
        patch.bounced_at = at;
        patch.error = data.bounce?.message ?? data.bounce?.type ?? "Studsade";
        const permanent = !/transient|temporary|soft/i.test(String(data.bounce?.type ?? ""));
        if (permanent && msg.to_email) await suppress(msg.to_email, "all", "Studsade (permanent)", "resend_bounce");
        await notify({ kind: "bounce", title: "Mejl studsade", body: `${msg.subject} → ${msg.to_email}`, link: `/admin/email/historik/${msg.id}`, dedupeKey: `bounce:${msg.id}` });
        break;
      }
      case "email.complained":
        patch.status = "complained";
        if (msg.to_email) await suppress(msg.to_email, "all", "Markerade som skräppost", "resend_complaint");
        await notify({ kind: "bounce", title: "Spamklagomål", body: `${msg.to_email} markerade "${msg.subject}" som skräppost. Adressen är spärrad.`, link: `/admin/email/historik/${msg.id}`, dedupeKey: `complaint:${msg.id}` });
        break;
      case "email.opened":
        patch.open_count = (msg.open_count ?? 0) + 1;
        if (!msg.opened_at) patch.opened_at = at;
        break;
      case "email.clicked":
        patch.click_count = (msg.click_count ?? 0) + 1;
        if (!msg.clicked_at) patch.clicked_at = at;
        break;
    }
    if (Object.keys(patch).length) await supabaseService.from("email_messages").update(patch).eq("id", msg.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = (err as Error)?.message ?? String(err);
    await logIntegrationError("email", `resend webhook ${type}: ${message}`);
    // 500 makes Resend retry; the svix-id row is removed so the retry is processed.
    if (svixId) await supabaseService.from("email_events").delete().eq("svix_id", svixId);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
