import { supabaseService } from "@/lib/supabase/service-client";
import { normalizeEmail } from "@/lib/email/system/format";
import { extractOrderNumber } from "./ingest";

if (typeof window !== "undefined") {
  throw new Error("lib/email/inbox/order-match.ts must never be imported into client code");
}

/**
 * The owner's rule: when a customer writes from another address than the one on the order (often
 * via the contact form, or with a typo in the address at checkout), we find the order ourselves
 * and never ask the customer to write from "the right" address.
 *
 * Clues, in order: an order number in the message, an e-mail address written in the message, the
 * phone number (contact form), an address that differs from the order's by a typo, and the full
 * name. A match counts only when every hit points to one customer (one order e-mail address);
 * then the newest of that customer's orders is used. Several customers with the same name, or
 * nothing found: no match, and the owner is flagged by the AI instead.
 */

export type OrderMatchVia = "order_number" | "email_in_text" | "phone" | "similar_email" | "name";

export const ORDER_MATCH_LABEL: Record<OrderMatchVia, string> = {
  order_number: "ordernumret i mejlet",
  email_in_text: "e-postadressen som kunden skrev i mejlet",
  phone: "telefonnumret",
  similar_email: "en nästan likadan e-postadress (stavfel)",
  name: "kundens namn",
};

export type OrderMatch = { orderId: string; orderEmail: string; via: OrderMatchVia };

type OrderHit = { id: string; email: string | null; created_at: string };

const LOOKBACK_DAYS = 180;
const EMAIL_IN_TEXT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function since(): string {
  return new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
}

export function normalizeName(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Swedish numbers in any format (+46 70…, 070-…) compare on their last nine digits. */
export function phoneKey(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 8 ? digits.slice(-9) : null;
}

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** A typo of the same address: same domain and a local part one or two characters off (short addresses: one missing or extra). */
export function isSimilarEmail(a: string, b: string): boolean {
  const [la, da] = normalizeEmail(a).split("@");
  const [lb, db] = normalizeEmail(b).split("@");
  if (!la || !lb || !da || !db) return false;
  if (la === lb) return da !== db && editDistance(da, db) <= 2;
  if (da !== db) return false;
  const shorter = Math.min(la.length, lb.length);
  if (shorter < 4) return false;
  if (shorter >= 8) return editDistance(la, lb) <= 2;
  // Short addresses: only a missing or extra character (anna@ and anni@ are two people).
  return Math.abs(la.length - lb.length) === 1 && editDistance(la, lb) === 1;
}

/** The newest order, if every hit belongs to one customer (one e-mail address). */
function single(hits: OrderHit[]): OrderHit | null {
  const withEmail = hits.filter((h) => h.email);
  if (!withEmail.length) return null;
  const emails = new Set(withEmail.map((h) => normalizeEmail(h.email!)));
  if (emails.size !== 1) return null;
  return withEmail.sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
}

async function ordersByIds(ids: string[]): Promise<OrderHit[]> {
  if (!ids.length) return [];
  const { data } = await supabaseService
    .from("orders")
    .select("id, email, created_at")
    .in("id", [...new Set(ids)].slice(0, 200))
    .is("hidden_at", null)
    .gte("created_at", since());
  return (data ?? []) as OrderHit[];
}

async function byOrderNumber(texts: string[]): Promise<OrderHit | null> {
  const se = texts.join("\n").match(/\bSE\s?(\d{5,10})\b/i);
  const n = extractOrderNumber(...texts) ?? se?.[1] ?? null;
  if (!n) return null;
  const { data } = await supabaseService.from("orders").select("id, email, created_at").in("order_number", [n, `#${n}`, `#SE${n}`, `SE${n}`]).is("hidden_at", null).limit(2);
  return single((data ?? []) as OrderHit[]);
}

async function byEmails(emails: string[]): Promise<OrderHit | null> {
  for (const e of emails) {
    const { data } = await supabaseService.from("orders").select("id, email, created_at").ilike("email", e).is("hidden_at", null).gte("created_at", since()).limit(20);
    const hit = single((data ?? []) as OrderHit[]);
    if (hit) return hit;
  }
  return null;
}

async function byPhone(phone: string | null): Promise<OrderHit | null> {
  const key = phoneKey(phone);
  if (!key) return null;
  const like = `%${key.slice(-7)}%`;
  const [orders, addresses, customers] = await Promise.all([
    supabaseService.from("orders").select("id, email, created_at, phone").ilike("phone", like).is("hidden_at", null).gte("created_at", since()).limit(50),
    supabaseService.from("addresses").select("order_id, phone").ilike("phone", like).not("order_id", "is", null).limit(50),
    supabaseService.from("customers").select("id, phone").ilike("phone", like).limit(20),
  ]);
  const ids = new Set<string>();
  for (const o of (orders.data ?? []) as any[]) if (phoneKey(o.phone) === key) ids.add(o.id);
  for (const a of (addresses.data ?? []) as any[]) if (phoneKey(a.phone) === key) ids.add(a.order_id);
  const customerIds = ((customers.data ?? []) as any[]).filter((c) => phoneKey(c.phone) === key).map((c) => c.id);
  if (customerIds.length) {
    const { data } = await supabaseService.from("orders").select("id").in("customer_id", customerIds).is("hidden_at", null).gte("created_at", since()).limit(50);
    for (const o of data ?? []) ids.add((o as any).id);
  }
  return single(await ordersByIds([...ids]));
}

async function bySimilarEmail(from: string): Promise<OrderHit | null> {
  const [local, domain] = normalizeEmail(from).split("@");
  if (!local || !domain) return null;
  // Candidates: same domain with a similar start, or the same local part at another domain.
  const prefix = local.slice(0, Math.min(3, local.length)).replace(/[%_]/g, "");
  const [sameDomain, sameLocal] = await Promise.all([
    supabaseService.from("orders").select("id, email, created_at").ilike("email", `${prefix}%@${domain}`).is("hidden_at", null).gte("created_at", since()).limit(200),
    supabaseService.from("orders").select("id, email, created_at").ilike("email", `${local.replace(/[%_]/g, "")}@%`).is("hidden_at", null).gte("created_at", since()).limit(50),
  ]);
  const hits = [...((sameDomain.data ?? []) as OrderHit[]), ...((sameLocal.data ?? []) as OrderHit[])].filter((o) => o.email && isSimilarEmail(from, o.email));
  return single(hits);
}

async function byName(name: string | null): Promise<OrderHit | null> {
  const full = normalizeName(name);
  if (full.split(" ").filter((t) => t.length >= 2).length < 2) return null; // a first name alone is not enough
  // Searched with the name as written (å, ä, ö), compared without accents.
  const raw = (name ?? "").replace(/[%_,()]/g, " ").trim().split(/\s+/).filter((t) => t.length >= 2);
  if (raw.length < 2) return null;
  const first = raw[0];
  const last = raw[raw.length - 1];
  const [addresses, customers] = await Promise.all([
    supabaseService.from("addresses").select("order_id, first_name, last_name").ilike("first_name", `%${first}%`).ilike("last_name", `%${last}%`).not("order_id", "is", null).limit(100),
    supabaseService.from("customers").select("id, first_name, last_name").ilike("first_name", `%${first}%`).ilike("last_name", `%${last}%`).limit(20),
  ]);
  const same = (r: any) => normalizeName(`${r.first_name ?? ""} ${r.last_name ?? ""}`) === full;
  const ids = ((addresses.data ?? []) as any[]).filter(same).map((a) => a.order_id as string);
  const customerIds = ((customers.data ?? []) as any[]).filter(same).map((c) => c.id as string);
  if (customerIds.length) {
    const { data } = await supabaseService.from("orders").select("id").in("customer_id", customerIds).is("hidden_at", null).gte("created_at", since()).limit(50);
    for (const o of data ?? []) ids.push((o as any).id);
  }
  return single(await ordersByIds(ids));
}

export async function findOrderByClues(input: { from: string; name?: string | null; phone?: string | null; texts?: string[] }): Promise<OrderMatch | null> {
  const from = normalizeEmail(input.from);
  const texts = (input.texts ?? []).filter(Boolean);
  const mentioned = [...new Set(texts.join("\n").match(EMAIL_IN_TEXT)?.map(normalizeEmail) ?? [])].filter((e) => e !== from && !e.endsWith("@jawhara.se")).slice(0, 3);
  const steps: Array<[OrderMatchVia, () => Promise<OrderHit | null>]> = [
    ["order_number", () => byOrderNumber(texts)],
    ["email_in_text", () => byEmails(mentioned)],
    ["phone", () => byPhone(input.phone ?? null)],
    ["similar_email", () => bySimilarEmail(from)],
    ["name", () => byName(input.name ?? null)],
  ];
  for (const [via, run] of steps) {
    const hit = await run().catch(() => null);
    if (hit?.email && normalizeEmail(hit.email) !== from) return { orderId: hit.id, orderEmail: normalizeEmail(hit.email), via };
  }
  return null;
}

/**
 * For a conversation whose sender is not the order's address: finds the order from everything the
 * customer wrote (name, phone from the contact form, order number, addresses in the text) and
 * stores it on the conversation, so the inbox and both AI flows use it. Kept once found.
 */
export async function matchConversationOrder(convId: string): Promise<OrderMatch | null> {
  const { data: conv } = await supabaseService.from("email_conversations").select("id, customer_email, customer_name, order_id, identity_verified, order_match").eq("id", convId).maybeSingle();
  if (!conv || conv.identity_verified) return null;
  if (conv.order_match && conv.order_id) {
    const { data: o } = await supabaseService.from("orders").select("email").eq("id", conv.order_id).maybeSingle();
    return o?.email ? { orderId: conv.order_id, orderEmail: normalizeEmail(o.email), via: conv.order_match as OrderMatchVia } : null;
  }
  const email = normalizeEmail(conv.customer_email ?? "");
  const [{ data: msgs }, { data: subs }] = await Promise.all([
    supabaseService.from("email_messages").select("from_name, subject, text_body").eq("conversation_id", convId).eq("direction", "inbound").order("created_at", { ascending: false }).limit(10),
    supabaseService.from("contact_submissions").select("name, phone").ilike("email", email).order("created_at", { ascending: false }).limit(5),
  ]);
  const names = [conv.customer_name, ...((subs ?? []) as any[]).map((s) => s.name), ...((msgs ?? []) as any[]).map((m) => m.from_name)].filter(Boolean) as string[];
  const phone = ((subs ?? []) as any[]).map((s) => s.phone).find(Boolean) ?? null;
  const texts = ((msgs ?? []) as any[]).flatMap((m) => [m.subject ?? "", m.text_body ?? ""]);

  let match: OrderMatch | null = null;
  match = await findOrderByClues({ from: email, name: names[0] ?? null, phone, texts });
  for (const n of names.slice(1)) {
    if (match) break;
    if (normalizeName(n) !== normalizeName(names[0])) match = await findOrderByClues({ from: email, name: n });
  }
  if (!match) return null;
  await supabaseService.from("email_conversations").update({ order_id: match.orderId, order_match: match.via, updated_at: new Date().toISOString() }).eq("id", convId);
  return match;
}
