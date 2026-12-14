import { Resend } from "resend";
import { supabaseService } from "@/lib/supabase/service-client";
import { logIntegrationError } from "@/lib/monitoring/log-integration-error";
import { fromHeader, getEmailSettings, type EmailSettings } from "./settings";
import { htmlToText, isValidEmail, normalizeEmail, normalizeSearch, stripTags } from "./format";
import { isBlocked } from "./suppressions";
import { notify } from "./notifications";
import { CJK, stripCjk } from "@/lib/tracking/swedish-text";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/deliver.ts must never be imported into client code");
}

export type SentBy = "automation" | "manual" | "ai" | "system" | "test";

export type DeliveryMeta = {
  sentBy: SentBy;
  automationKey?: string | null;
  templateKey?: string | null;
  adminId?: string | null;
  orderId?: string | null;
  customerId?: string | null;
  conversationId?: string | null;
  jobId?: string | null;
  isTest?: boolean;
  isMarketing?: boolean;
  isAutoReply?: boolean;
};

export type DeliveryInput = {
  to: string;
  subject: string;
  html: string;
  text?: string | null;
  kind?: "transactional" | "marketing" | "support";
  replyTo?: string | null;
  cc?: string[];
  inReplyTo?: string | null;
  references?: string | null;
  unsubscribeUrl?: string | null;
  idempotencyKey?: string | null;
  attachments?: Array<{ filename: string; content: Buffer | string; contentType?: string }>;
  meta: DeliveryMeta;
};

export type DeliveryResult =
  | { ok: true; messageId: string | null; providerId: string | null }
  | { ok: false; messageId: string | null; error: string; blocked?: boolean };

let resendClient: Resend | null = null;
function resend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  if (!resendClient) resendClient = new Resend(key);
  return resendClient;
}

function searchTextFor(input: DeliveryInput, text: string): string {
  return normalizeSearch([input.to, input.subject, text.slice(0, 1500)].join(" ")).slice(0, 4000);
}

async function logMessage(input: DeliveryInput, text: string, settings: EmailSettings, status: string, error?: string | null): Promise<string | null> {
  const m = input.meta;
  const { data, error: insertError } = await supabaseService
    .from("email_messages")
    .insert({
      direction: "outbound",
      conversation_id: m.conversationId ?? null,
      customer_id: m.customerId ?? null,
      order_id: m.orderId ?? null,
      from_email: (input.kind === "marketing" ? settings.marketingSenderAddress : input.kind === "support" ? settings.replyTo : settings.senderAddress).toLowerCase(),
      from_name: settings.senderName,
      to_email: normalizeEmail(input.to),
      cc: input.cc?.length ? input.cc : null,
      subject: input.subject,
      html: input.html,
      text_body: text,
      template_key: m.templateKey ?? null,
      automation_key: m.automationKey ?? null,
      job_id: m.jobId ?? null,
      sent_by: m.isTest ? "test" : m.sentBy,
      admin_id: m.adminId ?? null,
      status,
      error: error ?? null,
      in_reply_to: input.inReplyTo ?? null,
      references_header: input.references ?? null,
      is_test: !!m.isTest,
      is_auto_reply: !!m.isAutoReply,
      is_marketing: !!m.isMarketing,
      search_text: searchTextFor(input, text),
    })
    .select("id")
    .single();
  if (insertError) console.error("email_messages insert failed", insertError.message);
  return data?.id ?? null;
}

/**
 * The single path from Jawhara to Resend. Every e-mail -- automated, manual, AI, test -- is logged
 * in email_messages with who/what sent it. Suppressions are checked here as the last line of
 * defence (the worker checks them too, before rendering). Never throws.
 */
export async function deliverEmail(input: DeliveryInput): Promise<DeliveryResult> {
  const settings = await getEmailSettings();
  let text = input.text?.trim() || htmlToText(input.html);
  const kind = input.kind ?? "transactional";

  if (!isValidEmail(input.to)) {
    const messageId = await logMessage(input, text, settings, "failed", "Ogiltig e-postadress");
    return { ok: false, messageId, error: "Ogiltig e-postadress" };
  }
  if (!input.meta.isTest) {
    const blocked = await isBlocked(input.to, !!input.meta.isMarketing);
    if (blocked) {
      const messageId = await logMessage(input, text, settings, "suppressed", blocked);
      return { ok: false, messageId, error: blocked, blocked: true };
    }
  }

  const client = resend();
  if (!client) {
    const error = "RESEND_API_KEY saknas";
    await logIntegrationError("email", error, { subject: input.subject });
    const messageId = await logMessage(input, text, settings, "failed", error);
    return { ok: false, messageId, error };
  }

  // Last line of defence: no Chinese characters in any automatic e-mail (carrier texts are
  // translated at the source; this catches anything that slips through).
  if (input.meta.sentBy !== "manual" && CJK.test(`${input.subject}\n${text}`)) {
    await logIntegrationError("email", "Kinesisk text togs bort ur ett mejl", { subject: input.subject, automation: input.meta.automationKey ?? null });
    input = { ...input, subject: stripCjk(input.subject), html: input.html.replace(/【[^】]*】/g, "").replace(/[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]+/g, "") };
    text = stripCjk(text);
  }

  const messageId = await logMessage(input, text, settings, "queued");
  const headers: Record<string, string> = {};
  if (input.inReplyTo) headers["In-Reply-To"] = input.inReplyTo;
  if (input.references) headers["References"] = input.references;
  if (messageId) headers["X-Jawhara-Message-Id"] = messageId;
  if (input.meta.isAutoReply) headers["Auto-Submitted"] = "auto-replied";
  else if (input.meta.sentBy === "automation" || input.meta.sentBy === "system") headers["Auto-Submitted"] = "auto-generated";
  if (input.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${input.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  const tags = [
    { name: "kind", value: kind },
    ...(input.meta.automationKey ? [{ name: "automation", value: input.meta.automationKey.replace(/[^a-zA-Z0-9_-]/g, "_") }] : []),
    ...(messageId ? [{ name: "message", value: messageId }] : []),
  ];

  try {
    const { data, error } = await client.emails.send(
      {
        from: fromHeader(settings, kind),
        to: input.to.trim(),
        cc: input.cc?.length ? input.cc : undefined,
        subject: input.subject,
        html: input.html,
        text,
        replyTo: input.replyTo ?? settings.replyTo,
        headers,
        tags,
        attachments: input.attachments?.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
      },
      input.idempotencyKey ? { idempotencyKey: input.idempotencyKey.slice(0, 256) } : undefined
    );
    if (error) {
      const message = `${error.name ?? "resend_error"}: ${error.message}`;
      await logIntegrationError("email", message, { subject: input.subject, messageId });
      if (messageId) await supabaseService.from("email_messages").update({ status: "failed", error: message }).eq("id", messageId);
      if (!/^invalid_idempotent_request/.test(message)) {
        await notify({ kind: "send_failed", title: "Mejl kunde inte skickas", body: `${input.subject} → ${input.to}: ${message}`, link: messageId ? `/admin/email/historik/${messageId}` : null, dedupeKey: messageId ? `send_failed:${messageId}` : null });
      }
      return { ok: false, messageId, error: message };
    }
    const providerId = data?.id ?? null;
    if (messageId) {
      await supabaseService
        .from("email_messages")
        .update({ status: "sent", provider_id: providerId, sent_at: new Date().toISOString() })
        .eq("id", messageId);
    }
    return { ok: true, messageId, providerId };
  } catch (err) {
    const message = (err as Error)?.message ?? String(err);
    await logIntegrationError("email", message, { subject: input.subject, messageId });
    if (messageId) await supabaseService.from("email_messages").update({ status: "failed", error: message }).eq("id", messageId);
    return { ok: false, messageId, error: message };
  }
}

/** Short preview for lists. */
export function snippetOf(text: string | null | undefined): string {
  return stripTags(text ?? "", 180);
}
