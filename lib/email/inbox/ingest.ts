import crypto from "crypto";
import { supabaseService } from "@/lib/supabase/service-client";
import { getEmailSettings } from "@/lib/email/system/settings";
import { notify } from "@/lib/email/system/notifications";
import { displayOrderNumber } from "@/lib/email/system/order-context";
import { htmlToText, isValidEmail, normalizeEmail, normalizeSearch, stripTags } from "@/lib/email/system/format";

if (typeof window !== "undefined") {
  throw new Error("lib/email/inbox/ingest.ts must never be imported into client code");
}

export type InboundAttachment = { filename: string; contentType: string; content?: Buffer | null; downloadUrl?: string | null; size?: number | null };

export type InboundEmail = {
  from: string;
  fromName?: string | null;
  to?: string[];
  cc?: string[];
  subject: string;
  text?: string | null;
  html?: string | null;
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  headers?: Record<string, string>;
  attachments?: InboundAttachment[];
  receivedAt?: string | null;
  providerId?: string | null;
  source?: "email" | "contact_form";
  phone?: string | null;
  /**
   * Set when the receiving mailbox already checked the sender (Gmail: the mail is in the inbox, not
   * spam, and has no Reply-To pointing elsewhere). Otherwise SPF/DKIM headers decide.
   */
  trustedSender?: boolean;
  /** Put the message in this conversation (Gmail thread already mirrored in admin). */
  conversationId?: string | null;
};

export type IngestResult = { status: "stored" | "duplicate" | "ignored"; conversationId?: string; messageId?: string; reason?: string; isAutoReply?: boolean };

// Attachments: only documents and pictures a customer would plausibly send; everything else is
// kept out of storage (recorded as blocked so staff can see something was sent).
const SAFE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/heic", "image/heif", "application/pdf", "text/plain"]);
const BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|js|jse|vbs|vbe|wsf|ps1|msi|dll|jar|apk|app|dmg|iso|html?|svg|xhtml|zip|rar|7z|gz|tar|docm|xlsm|pptm|lnk|reg|hta)$/i;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const ORDER_RE = /(?:#|order(?:nummer|nr)?\.?\s*:?\s*#?|beställning(?:snummer)?\s*:?\s*#?)\s*(\d{5,10})\b/i;

export function extractOrderNumber(...texts: Array<string | null | undefined>): string | null {
  for (const t of texts) {
    if (!t) continue;
    const m = t.match(ORDER_RE);
    if (m) return m[1];
  }
  return null;
}

export function normalizeSubject(subject: string): string {
  return subject
    .replace(/^\s*((re|sv|vb|fw|fwd|aw|antw)\s*(\[\d+\])?\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Auto-replies, bounces and bulk mail never get a reply (prevents loops between auto-responders). */
export function detectAutoReply(email: InboundEmail): string | null {
  const h = Object.fromEntries(Object.entries(email.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const auto = h["auto-submitted"];
  if (auto && auto.toLowerCase() !== "no") return "Auto-Submitted";
  if (/^(bulk|junk|list|auto_reply)$/i.test(h["precedence"] ?? "")) return "Precedence";
  if (h["x-autoreply"] || h["x-autorespond"] || h["x-auto-response-suppress"]?.match(/all|oof|autoreply/i)) return "Autosvar";
  if (h["list-id"] || h["list-unsubscribe"]) return "Nyhetsbrev";
  if (/^(mailer-daemon|postmaster|no-?reply|noreply|do-?not-?reply)@/i.test(email.from)) return "Systemavsändare";
  if (/^(automatiskt svar|autosvar|out of office|abwesenheit|auto(matic)? ?reply|frånvaro)/i.test(email.subject.trim())) return "Frånvaromeddelande";
  return null;
}

function cleanBody(email: InboundEmail): string {
  const text = (email.text && email.text.trim()) || (email.html ? htmlToText(email.html) : "");
  return text.replace(/\r\n/g, "\n").slice(0, 100_000);
}

/** The new part of a reply (quoted history below "On ... wrote:" / "Den ... skrev:" removed). */
/**
 * False when the receiving mail server says the From address is forged: DMARC fail, or both SPF
 * and DKIM failing. No Authentication-Results header (e.g. the contact form) counts as unknown
 * and is accepted, because replies only ever go back to that same address.
 */
export function senderAuthenticated(headers: Record<string, string>): boolean {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === "authentication-results");
  if (!key) return true;
  const v = String(headers[key]).toLowerCase();
  if (/dmarc=fail/.test(v)) return false;
  const spfFail = /spf=(fail|softfail)/.test(v);
  const dkimFail = /dkim=(fail|none)/.test(v) && !/dkim=pass/.test(v);
  return !(spfFail && dkimFail);
}

export function stripQuoted(text: string): string {
  const lines = text.split("\n");
  const cut = lines.findIndex(
    (l) =>
      /^(on|den|am|le|el)\s.+(wrote|skrev|schrieb|a écrit|escribió):?\s*$/i.test(l.trim()) ||
      // Swedish Gmail/Apple Mail put the verb before the sender: "Den 3 dec. 2026 kl. 10:12 skrev Jawhara <support@jawhara.se>:"
      /\b(skrev|wrote|schrieb)\b.*<[^>\s]+@[^>\s]+>\s*:\s*$/i.test(l.trim()) ||
      /^-{2,}\s*(original message|ursprungligt meddelande|vidarebefordrat meddelande|forwarded message)/i.test(l.trim()) ||
      /^från:\s/i.test(l.trim()) ||
      /^from:\s.+@/i.test(l.trim())
  );
  const kept = (cut > 0 ? lines.slice(0, cut) : lines).filter((l) => !l.startsWith(">"));
  return kept.join("\n").trim() || text.trim();
}

async function storeAttachments(conversationId: string, attachments: InboundAttachment[]): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  for (const a of attachments.slice(0, 10)) {
    const filename = (a.filename || "bilaga").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120);
    const type = (a.contentType || "application/octet-stream").toLowerCase().split(";")[0];
    const meta: Record<string, unknown> = { filename, contentType: type, size: a.size ?? null };
    if (BLOCKED_EXT.test(filename) || !SAFE_TYPES.has(type)) {
      out.push({ ...meta, blocked: "Filtypen tas inte emot av säkerhetsskäl" });
      continue;
    }
    let content = a.content ?? null;
    if (!content && a.downloadUrl && /^https:\/\//.test(a.downloadUrl)) {
      try {
        const res = await fetch(a.downloadUrl);
        if (res.ok) content = Buffer.from(await res.arrayBuffer());
      } catch {
        content = null;
      }
    }
    if (!content) {
      out.push({ ...meta, blocked: "Kunde inte hämtas" });
      continue;
    }
    if (content.length > MAX_ATTACHMENT_BYTES) {
      out.push({ ...meta, size: content.length, blocked: "För stor (max 10 MB)" });
      continue;
    }
    // Content sniffing: the bytes must match the claimed type (a renamed executable is refused).
    const head = content.subarray(0, 12);
    const isPdf = head.subarray(0, 4).toString() === "%PDF";
    const isPng = head[0] === 0x89 && head.subarray(1, 4).toString() === "PNG";
    const isJpg = head[0] === 0xff && head[1] === 0xd8;
    const isGif = head.subarray(0, 3).toString() === "GIF";
    const isWebp = head.subarray(0, 4).toString() === "RIFF" && head.subarray(8, 12).toString() === "WEBP";
    const isHeic = head.subarray(4, 8).toString() === "ftyp";
    const okBytes =
      (type === "application/pdf" && isPdf) ||
      (type === "image/png" && isPng) ||
      (type === "image/jpeg" && isJpg) ||
      (type === "image/gif" && isGif) ||
      (type === "image/webp" && isWebp) ||
      ((type === "image/heic" || type === "image/heif") && isHeic) ||
      (type === "text/plain" && !content.includes(0));
    if (!okBytes) {
      out.push({ ...meta, size: content.length, blocked: "Innehållet matchar inte filtypen" });
      continue;
    }
    const path = `${conversationId}/${crypto.randomUUID()}-${filename}`;
    const { error } = await supabaseService.storage.from("email-attachments").upload(path, content, { contentType: type, upsert: false });
    out.push(error ? { ...meta, size: content.length, blocked: `Lagring misslyckades: ${error.message}` } : { ...meta, size: content.length, path });
  }
  return out;
}

async function findConversation(email: InboundEmail, from: string, orderNumber: string | null, settingsPlus: boolean): Promise<string | null> {
  // 1. Plus-addressed Reply-To (support+c<conversation id without dashes>@...).
  if (settingsPlus) {
    for (const addr of [...(email.to ?? []), ...(email.cc ?? [])]) {
      const m = addr.match(/\+c([0-9a-f]{32})@/i);
      if (m) {
        const h = m[1].toLowerCase();
        const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
        const { data } = await supabaseService.from("email_conversations").select("id").eq("id", id).ilike("customer_email", from).limit(1);
        if (data?.[0]) return data[0].id;
      }
    }
  }
  // 2. Headers: a reply to a message we have (the customer's own earlier message or our reply).
  const refs = [email.inReplyTo, ...(email.references ?? "").split(/\s+/)].map((r) => (r ?? "").trim()).filter(Boolean);
  if (refs.length) {
    const { data } = await supabaseService.from("email_messages").select("conversation_id").in("message_id_header", refs.slice(-20)).not("conversation_id", "is", null).limit(1);
    if (data?.[0]?.conversation_id) return data[0].conversation_id;
  }
  // 3. Same customer + same order, recent.
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  if (orderNumber) {
    const { data: orders } = await supabaseService.from("orders").select("id").in("order_number", [orderNumber, `#${orderNumber}`]).limit(1);
    if (orders?.[0]) {
      const { data } = await supabaseService.from("email_conversations").select("id").ilike("customer_email", from).eq("order_id", orders[0].id).gte("last_message_at", since).order("last_message_at", { ascending: false }).limit(1);
      if (data?.[0]) return data[0].id;
    }
  }
  // 4. Same customer + same subject (without Re:/Sv:), recent.
  const subj = normalizeSubject(email.subject);
  if (subj) {
    const { data } = await supabaseService.from("email_conversations").select("id, subject").ilike("customer_email", from).gte("last_message_at", since).order("last_message_at", { ascending: false }).limit(10);
    const hit = (data ?? []).find((c: any) => normalizeSubject(c.subject ?? "") === subj);
    if (hit) return hit.id;
  }
  return null;
}

/**
 * Stores one inbound customer e-mail (or contact-form message) in the inbox: dedupes on
 * Message-ID, threads it, links customer and order (identity is only "verified" when the order
 * really belongs to the sender's address), keeps attachments private and safe, and notifies staff.
 * The content is stored as data -- nothing in it is ever executed or followed.
 */
export async function ingestInbound(email: InboundEmail): Promise<IngestResult> {
  const from = normalizeEmail(email.from || "");
  if (!isValidEmail(from)) return { status: "ignored", reason: "Ogiltig avsändare" };
  const settings = await getEmailSettings();

  // kontakt@ sends the contact-form notifications; those are ingested directly by the form, so a
  // forwarded copy must not become a second conversation.
  const own = [settings.senderAddress, settings.marketingSenderAddress, settings.replyTo, "kontakt@jawhara.se"].map((a) => a.toLowerCase());
  if (own.includes(from)) return { status: "ignored", reason: "Eget utskick" };
  const ignore = settings.inbound.ignoreSenders.map((s) => s.toLowerCase()).filter(Boolean);
  if (ignore.some((s) => (s.includes("@") ? from === s || (s.endsWith("@") && from.startsWith(s)) : from.endsWith(`@${s}`) || from.startsWith(`${s}@`)))) {
    return { status: "ignored", reason: "Avsändaren ignoreras enligt inställningarna" };
  }

  const messageIdHeader = email.messageId?.trim() || null;
  if (messageIdHeader) {
    const { data: dup } = await supabaseService.from("email_messages").select("id, conversation_id").eq("message_id_header", messageIdHeader).eq("direction", "inbound").limit(1);
    if (dup?.[0]) return { status: "duplicate", conversationId: dup[0].conversation_id ?? undefined, messageId: dup[0].id };
  }
  if (email.providerId) {
    const { data: dup } = await supabaseService.from("email_messages").select("id, conversation_id").eq("provider_id", email.providerId).limit(1);
    if (dup?.[0]) return { status: "duplicate", conversationId: dup[0].conversation_id ?? undefined, messageId: dup[0].id };
  }

  const autoReason = detectAutoReply(email);
  const body = cleanBody(email);
  const fresh = stripQuoted(body);
  const orderNumber = extractOrderNumber(email.subject, fresh, body);

  // Customer and order. Identity is verified only when the order is registered to this address
  // and the receiving server did not report the sender as forged (SPF/DKIM/DMARC). Replies always
  // go to the sender's own address, so order details only ever reach the order's real e-mail box.
  const senderTrusted = email.trustedSender ?? senderAuthenticated(email.headers ?? {});
  const { data: customer } = await supabaseService.from("customers").select("id, first_name, last_name").ilike("email", from).limit(1).maybeSingle();
  let orderId: string | null = null;
  let identityVerified = false;
  if (orderNumber) {
    const { data: o } = await supabaseService.from("orders").select("id, email").in("order_number", [orderNumber, `#${orderNumber}`]).limit(1).maybeSingle();
    if (o) {
      orderId = o.id;
      identityVerified = senderTrusted && !!o.email && normalizeEmail(o.email) === from;
    }
  }
  if (!orderId) {
    const { data: latest } = await supabaseService.from("orders").select("id").ilike("email", from).is("hidden_at", null).order("created_at", { ascending: false }).limit(1);
    if (latest?.[0]) {
      orderId = latest[0].id;
      identityVerified = senderTrusted; // the sender's own address placed this order
    }
  }

  const name = email.fromName?.replace(/["<>]/g, "").trim() || (customer ? [customer.first_name, customer.last_name].filter(Boolean).join(" ") : null) || null;
  let conversationId = email.conversationId || (await findConversation(email, from, orderNumber, settings.inbound.plusAddressing));
  const now = email.receivedAt ?? new Date().toISOString();
  const snippet = stripTags(fresh, 180);

  if (!conversationId) {
    const { data: conv, error } = await supabaseService
      .from("email_conversations")
      .insert({
        customer_id: customer?.id ?? null,
        customer_email: from,
        customer_name: name,
        subject: email.subject.slice(0, 300) || "(inget ämne)",
        order_id: orderId,
        identity_verified: identityVerified,
        source: email.source ?? "email",
        status: "open",
        needs_reply: !autoReason,
        is_read: false,
        last_message_at: now,
        snippet,
        search_text: "",
      })
      .select("id")
      .single();
    if (error || !conv) throw new Error(`Kunde inte skapa konversation: ${error?.message}`);
    conversationId = conv.id as string;
  }

  const attachments = email.attachments?.length ? await storeAttachments(conversationId, email.attachments) : [];
  const { data: msg, error: msgError } = await supabaseService
    .from("email_messages")
    .insert({
      direction: "inbound",
      conversation_id: conversationId,
      customer_id: customer?.id ?? null,
      order_id: orderId,
      from_email: from,
      from_name: name,
      to_email: (email.to?.[0] ?? settings.replyTo).toLowerCase(),
      cc: email.cc?.length ? email.cc : null,
      subject: email.subject.slice(0, 500),
      html: email.html ? email.html.slice(0, 500_000) : null,
      text_body: body,
      sent_by: "customer",
      status: "received",
      provider_id: email.providerId ?? null,
      message_id_header: messageIdHeader,
      in_reply_to: email.inReplyTo ?? null,
      references_header: email.references ?? null,
      attachments,
      is_auto_reply: !!autoReason,
      sent_at: now,
      search_text: normalizeSearch(`${from} ${name ?? ""} ${email.subject} ${fresh.slice(0, 2000)}`).slice(0, 4000),
    })
    .select("id")
    .single();
  if (msgError || !msg) throw new Error(`Kunde inte spara meddelandet: ${msgError?.message}`);

  await refreshConversation(conversationId, {
    reopen: !autoReason,
    needsReply: !autoReason,
    orderId,
    identityVerified,
    customerId: customer?.id ?? null,
    name,
  });

  if (!autoReason) {
    let orderLabel = "";
    if (orderId) {
      const { data: o } = await supabaseService.from("orders").select("order_number").eq("id", orderId).maybeSingle();
      orderLabel = o ? ` (${displayOrderNumber(o.order_number)})` : "";
    }
    await notify({ kind: "new_message", title: `Nytt mejl från ${name ?? from}${orderLabel}`, body: snippet, link: `/admin/email/inkorg/${conversationId}`, dedupeKey: `msg:${msg.id}` });
  }
  return { status: "stored", conversationId, messageId: msg.id, isAutoReply: !!autoReason, reason: autoReason ?? undefined };
}

/** Recomputes a conversation's counters, snippet and search text from its messages. */
export async function refreshConversation(
  conversationId: string,
  opts: { reopen?: boolean; needsReply?: boolean; orderId?: string | null; identityVerified?: boolean; customerId?: string | null; name?: string | null } = {}
): Promise<void> {
  const { data: conv } = await supabaseService.from("email_conversations").select("*").eq("id", conversationId).maybeSingle();
  if (!conv) return;
  const { data: msgs } = await supabaseService
    .from("email_messages")
    .select("direction, created_at, sent_at, text_body, subject, from_email, is_auto_reply, status")
    .eq("conversation_id", conversationId)
    .order("created_at");
  const list = (msgs ?? []) as any[];
  const real = list.filter((m) => m.status !== "test_blocked");
  const inbound = real.filter((m) => m.direction === "inbound");
  const outbound = real.filter((m) => m.direction === "outbound" && ["sent", "delivered", "queued"].includes(m.status));
  const last = real[real.length - 1];
  const lastInbound = inbound[inbound.length - 1];
  const lastOutbound = outbound[outbound.length - 1];
  const firstInboundAt = inbound[0]?.sent_at ?? inbound[0]?.created_at ?? null;
  const firstResponse = firstInboundAt ? outbound.find((m) => (m.sent_at ?? m.created_at) > firstInboundAt) : null;
  const patch: Record<string, unknown> = {
    message_count: real.length,
    last_message_at: last?.sent_at ?? last?.created_at ?? conv.last_message_at,
    last_inbound_at: lastInbound?.sent_at ?? lastInbound?.created_at ?? null,
    last_outbound_at: lastOutbound?.sent_at ?? lastOutbound?.created_at ?? null,
    first_response_at: conv.first_response_at ?? firstResponse?.sent_at ?? firstResponse?.created_at ?? null,
    snippet: last ? stripTags(stripQuoted(last.text_body ?? ""), 180) : conv.snippet,
    search_text: normalizeSearch([conv.customer_email, conv.customer_name ?? opts.name ?? "", conv.subject, ...list.slice(-8).map((m) => `${m.subject} ${(m.text_body ?? "").slice(0, 800)}`)].join(" ")).slice(0, 8000),
    updated_at: new Date().toISOString(),
  };
  if (opts.reopen) {
    patch.status = conv.status === "closed" ? "open" : conv.status === "pending" ? "open" : conv.status;
    patch.archived_at = null;
    patch.is_read = false;
    patch.closed_at = null;
  }
  if (opts.needsReply !== undefined) patch.needs_reply = opts.needsReply;
  if (opts.orderId && !conv.order_id) patch.order_id = opts.orderId;
  if (opts.identityVerified && !conv.identity_verified) patch.identity_verified = true;
  if (opts.customerId && !conv.customer_id) patch.customer_id = opts.customerId;
  if (opts.name && !conv.customer_name) patch.customer_name = opts.name;
  await supabaseService.from("email_conversations").update(patch).eq("id", conversationId);
}
