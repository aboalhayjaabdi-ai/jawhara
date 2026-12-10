import { supabaseService } from "@/lib/supabase/service-client";
import { deliverEmail } from "@/lib/email/system/deliver";
import { renderSupportReply } from "@/lib/email/system/catalog";
import { getEmailSettings } from "@/lib/email/system/settings";
import { refreshConversation } from "./ingest";

if (typeof window !== "undefined") {
  throw new Error("lib/email/inbox/reply.ts must never be imported into client code");
}

export function replySubject(subject: string): string {
  const s = (subject || "").trim();
  return /^(re|sv)\s*:/i.test(s) ? s : `Re: ${s || "Ditt ärende"}`;
}

/**
 * Sends a reply in a conversation: simple personal layout, from support@, threaded to the
 * customer's last message (In-Reply-To/References). Used for manual replies and approved AI drafts.
 */
export async function sendConversationReply(input: {
  conversationId: string;
  text: string;
  adminId: string | null;
  sentBy: "manual" | "ai";
  isAutoReply?: boolean;
}): Promise<{ ok: true; messageId: string | null } | { ok: false; error: string }> {
  const text = input.text.trim();
  if (text.length < 2) return { ok: false, error: "Svaret är tomt" };
  const { data: conv } = await supabaseService.from("email_conversations").select("*").eq("id", input.conversationId).maybeSingle();
  if (!conv) return { ok: false, error: "Konversationen finns inte" };
  const { data: lastInbound } = await supabaseService
    .from("email_messages")
    .select("message_id_header, references_header, subject")
    .eq("conversation_id", conv.id)
    .eq("direction", "inbound")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const settings = await getEmailSettings();
  const subject = replySubject(lastInbound?.subject || conv.subject);
  const rendered = renderSupportReply(text, subject);
  const references = [lastInbound?.references_header, lastInbound?.message_id_header].filter(Boolean).join(" ").trim() || null;
  const replyTo = settings.inbound.plusAddressing ? settings.replyTo.replace("@", `+c${conv.id.replace(/-/g, "")}@`) : settings.replyTo;

  const res = await deliverEmail({
    to: conv.customer_email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    kind: "support",
    replyTo,
    inReplyTo: lastInbound?.message_id_header ?? null,
    references,
    meta: {
      sentBy: input.sentBy,
      adminId: input.adminId,
      conversationId: conv.id,
      customerId: conv.customer_id,
      orderId: conv.order_id,
      templateKey: "support_reply",
      automationKey: input.isAutoReply ? "ai_auto_reply" : "support_reply",
      isAutoReply: !!input.isAutoReply,
    },
  });
  if (!res.ok) return { ok: false, error: res.error };
  await supabaseService
    .from("email_conversations")
    .update({ status: conv.status === "closed" ? "closed" : "pending", needs_reply: false, is_read: true, awaiting_approval: false, auto_handled: input.isAutoReply ? true : conv.auto_handled })
    .eq("id", conv.id);
  await refreshConversation(conv.id);
  return { ok: true, messageId: res.messageId };
}
