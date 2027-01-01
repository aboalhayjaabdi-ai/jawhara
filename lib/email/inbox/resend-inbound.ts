import crypto from "crypto";
import type { InboundEmail } from "./ingest";

if (typeof window !== "undefined") {
  throw new Error("lib/email/inbox/resend-inbound.ts must never be imported into client code");
}

/**
 * Resend signs webhooks with Svix: HMAC-SHA256 over "<svix-id>.<svix-timestamp>.<raw body>" with
 * the base64 secret after "whsec_". Several signatures may be sent ("v1,<sig> v1,<sig>"); any match
 * is accepted. Timestamps older/newer than 5 minutes are refused (replay protection).
 */
export function verifySvixSignature(rawBody: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, secret: string | undefined): boolean {
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false;
  const ts = Number(headers.timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${headers.id}.${headers.timestamp}.${rawBody}`).digest("base64");
  const expectedBuf = Buffer.from(expected);
  return headers.signature.split(" ").some((part) => {
    const [, sig] = part.split(",");
    if (!sig) return false;
    const buf = Buffer.from(sig);
    return buf.length === expectedBuf.length && crypto.timingSafeEqual(buf, expectedBuf);
  });
}

/** API key allowed to read received e-mails (the sending-only key cannot). */
function receivingKey(): string | null {
  return process.env.RESEND_RECEIVING_API_KEY || process.env.RESEND_FULL_API_KEY || process.env.RESEND_API_KEY || null;
}

function headerMap(raw: unknown): Record<string, string> {
  if (!raw) return {};
  if (Array.isArray(raw)) return Object.fromEntries(raw.map((h: any) => [String(h.name ?? h.key ?? ""), String(h.value ?? "")]).filter(([k]) => k));
  if (typeof raw === "object") return Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : String(v)]));
  return {};
}

function parseAddress(value: unknown): { email: string; name: string | null } {
  const s = String(value ?? "");
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { email: m[2].trim(), name: m[1].trim() || null };
  return { email: s.trim(), name: null };
}

/** Fetches a received e-mail's full content and attachment download links from Resend. */
export async function fetchResendReceived(emailId: string): Promise<InboundEmail> {
  const key = receivingKey();
  if (!key) throw new Error("Ingen Resend-nyckel för inkommande mejl (RESEND_RECEIVING_API_KEY)");
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`Resend receiving ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const e = (await res.json()) as any;
  const headers = headerMap(e.headers);
  const from = parseAddress(e.from);
  let attachments: InboundEmail["attachments"] = [];
  if (Array.isArray(e.attachments) && e.attachments.length) {
    const a = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}/attachments`, { headers: { Authorization: `Bearer ${key}` } });
    if (a.ok) {
      const list = ((await a.json()) as any)?.data ?? [];
      attachments = list.map((x: any) => ({ filename: x.filename, contentType: x.content_type, size: x.size ?? null, downloadUrl: x.download_url ?? null }));
    }
  }
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    from: from.email,
    fromName: from.name,
    to: (Array.isArray(e.to) ? e.to : [e.to]).filter(Boolean).map((x: unknown) => parseAddress(x).email),
    cc: (Array.isArray(e.cc) ? e.cc : []).map((x: unknown) => parseAddress(x).email),
    subject: String(e.subject ?? ""),
    text: e.text ?? null,
    html: e.html ?? null,
    messageId: e.message_id ?? lower["message-id"] ?? null,
    inReplyTo: lower["in-reply-to"] ?? null,
    references: lower["references"] ?? null,
    headers,
    attachments,
    receivedAt: e.created_at ?? null,
    providerId: emailId,
    source: "email",
  };
}
