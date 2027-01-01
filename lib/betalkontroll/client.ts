import { signedHeaders } from "./signature";

if (typeof window !== "undefined") {
  throw new Error("lib/betalkontroll/client.ts must never be imported into client code");
}

/**
 * Adminpanelens enda väg till det fristående betalsystemet (eget Vercel- och Supabase-projekt).
 * Används bara från /admin/klarna-kontroll, på servern. Betalsystemet sköter all kontakt med
 * Shopify; här finns varken dess Shopify-nycklar eller någon åtkomst till dess databas.
 */

export type Review = {
  order_gid: string; order_name: string; order_created_at: string; mode: "test" | "live";
  status: string; method: string | null; option: string | null; reason: string | null; decided_by: string | null;
  hold_status: string; capture_status: string; cancel_status: string; cancelled_at: string | null; refund_status: string;
  discount_status: string; discount_code: string | null; email_status: string;
  last_error: string | null; attention: boolean; done: boolean;
  evidence?: { found?: { path: string; value: string }[]; fields?: string[] } | null;
};
export type LogEvent = { id: number; at: string; order_gid: string | null; order_name?: string | null; actor: string; event: string; detail: string | null };
export type Run = { id: number; started_at: string; finished_at: string | null; ok: boolean | null; fresh: number | null; handled: number | null; error: string | null };
export type Status = {
  mode: "test" | "live"; activeFrom: string; missing: string[];
  health: { ok: boolean; last: string | null; error: string | null; errorAt: string | null };
  stats: { options: { option: string | null; n: number }[]; klarna: number; identified: number; unknownMethod: number; manual: number; attention: number };
};
export type Preflight = { ok: boolean; checks: { ok: boolean; text: string }[]; mail: { subject: string; text: string } };

export const isConfigured = () => !!process.env.BETALKONTROLL_URL && !!process.env.BETALKONTROLL_API_KEY;

export async function callBetalkontroll<T>(payload: { action: string; [key: string]: unknown }, timeoutMs = 15_000): Promise<T> {
  const url = process.env.BETALKONTROLL_URL, key = process.env.BETALKONTROLL_API_KEY;
  if (!url || !key) throw new Error("Betalsystemet är inte anslutet.");
  if (!url.startsWith("https://")) throw new Error("BETALKONTROLL_URL måste börja med https://");
  const body = JSON.stringify(payload);
  let res: Response;
  try {
    res = await fetch(new URL("/api/admin", url), { method: "POST", headers: signedHeaders(key, body), body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new Error("Betalsystemet svarar inte.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ? `Betalsystemet: ${data.error}` : `Betalsystemet svarade ${res.status}.`);
  return data as T;
}
