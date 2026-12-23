import { supabaseService } from "@/lib/supabase/service-client";
import { stripQuoted } from "@/lib/email/inbox/ingest";
import { formatShortDateTime } from "@/lib/email/system/format";
import { redactPersonalData } from "./prompt";

if (typeof window !== "undefined") {
  throw new Error("lib/email/ai/thread.ts must never be imported into client code");
}

function escapeAttr(s: string): string {
  return s.replace(/[<>"&]/g, " ");
}

/**
 * A conversation as the AI sees it: customer text as tagged data, our replies, automated mails as
 * one line each. Personal identifiers are redacted. Shared by the server AI and Claude via Gmail.
 */
export async function threadText(conversationId: string, limit = 10): Promise<{ text: string; latestAttachments: number }> {
  const { data } = await supabaseService
    .from("email_messages")
    .select("direction, sent_by, template_key, subject, text_body, attachments, created_at, is_test, status")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  const rows = (data ?? []).filter((m) => !m.is_test && m.status !== "test_blocked").reverse();
  const parts: string[] = [];
  let latestAttachments = 0;
  for (const m of rows) {
    const when = formatShortDateTime(m.created_at);
    if (m.direction === "inbound") {
      const body = redactPersonalData(stripQuoted(String(m.text_body ?? ""))).slice(0, 3000);
      const atts = Array.isArray(m.attachments) ? (m.attachments as Array<{ filename?: string; blocked?: boolean }>) : [];
      latestAttachments = atts.length;
      const attLine = atts.length ? `\n[Bifogade filer: ${atts.map((a) => escapeAttr(String(a.filename ?? "fil")).slice(0, 80)).join(", ")}. Innehållet har inte lästs.]` : "";
      parts.push(`<kundmeddelande datum="${when}" ämne="${escapeAttr(String(m.subject ?? "")).slice(0, 150)}">\n${body}${attLine}\n</kundmeddelande>`);
    } else if (m.template_key === "support_reply" || m.sent_by === "manual" || m.sent_by === "ai") {
      parts.push(`<vårt_svar datum="${when}">\n${redactPersonalData(String(m.text_body ?? "")).slice(0, 2000)}\n</vårt_svar>`);
    } else {
      parts.push(`[${when}: automatiskt mejl skickat till kunden: "${escapeAttr(String(m.subject ?? ""))}"]`);
    }
  }
  return { text: parts.join("\n\n"), latestAttachments };
}
