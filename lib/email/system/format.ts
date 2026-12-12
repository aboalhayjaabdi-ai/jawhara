// Pure helpers shared by every e-mail: escaping, money, dates (always Europe/Stockholm), and the
// plain-text version of an HTML e-mail. No database, no network -- safe to unit test.

export const TIME_ZONE = "Europe/Stockholm";

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** "1 299 kr" -- whole kronor, Swedish grouping. Never prints NaN: a missing amount is "0 kr". */
export function formatSek(amount: number | string | null | undefined): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  const rounded = Math.round(safe * 100) / 100;
  const hasOre = Math.abs(rounded - Math.round(rounded)) > 0.004;
  return `${rounded.toLocaleString("sv-SE", { minimumFractionDigits: hasOre ? 2 : 0, maximumFractionDigits: 2 })} kr`;
}

/** "10 december 2026" in Swedish time. Empty string for a missing/invalid date. */
export function formatDate(value: string | Date | null | undefined, opts: { withTime?: boolean } = {}): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("sv-SE", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(opts.withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/** Short admin date: "10 dec. 14:05" (this year) or "10 dec. 2025". */
export function formatShortDateTime(value: string | Date | null | undefined): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const sameYear = d.toLocaleString("sv-SE", { timeZone: TIME_ZONE, year: "numeric" }) === new Date().toLocaleString("sv-SE", { timeZone: TIME_ZONE, year: "numeric" });
  return d.toLocaleString("sv-SE", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    ...(sameYear ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }),
  });
}

/** The calendar date (YYYY-MM-DD) of an instant in Swedish time. */
export function stockholmDateKey(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The UTC instant at which a Swedish calendar day (YYYY-MM-DD) starts, DST-correct. */
export function stockholmDayStart(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  // Try both possible offsets (CET +1, CEST +2) and keep the one that maps back to this date at 00:00.
  for (const offset of [1, 2]) {
    const candidate = new Date(Date.UTC(y, m - 1, d, -offset, 0, 0));
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(candidate));
    if (stockholmDateKey(candidate) === dateKey && hour === 0) return candidate;
  }
  return new Date(Date.UTC(y, m - 1, d, -1, 0, 0));
}

/** First name only, for greetings ("Hej Sara,"). Null when nothing usable. */
export function firstNameOf(name: string | null | undefined): string | null {
  if (!name) return null;
  const first = name.trim().split(/\s+/)[0];
  if (!first || first.length > 40 || /[@<>{}]/.test(first)) return null;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

const ENTITY_MAP: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&middot;": "·", "&ndash;": "–", "&mdash;": "—" };

/**
 * Plain-text version of an HTML e-mail: links become "text (url)", block elements become line
 * breaks, hidden preheader/hidden blocks are dropped. Good enough for the multipart/alternative
 * text part that spam filters and text-only clients read.
 */
export function htmlToText(html: string): string {
  let s = html;
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(head|style|script|title)[^>]*>[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<[^>]+data-text="skip"[^>]*>[\s\S]*?<\/(div|span|td|table)>/gi, "");
  s = s.replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const label = inner.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (!label) return "";
    if (href.startsWith("mailto:")) return label;
    return label === href ? href : `${label} (${href})`;
  });
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|h1|h2|h3|h4|tr|table|li)>/gi, "\n");
  s = s.replace(/<li[^>]*>/gi, "- ");
  s = s.replace(/<\/td>/gi, "  ");
  s = s.replace(/<[^>]+>/g, "");
  s = s.replace(/&[a-z#0-9]+;/gi, (e) => ENTITY_MAP[e] ?? (e.startsWith("&#") ? String.fromCharCode(Number(e.slice(2, -1))) : " "));
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Strips tags for snippets/search, collapsing whitespace. */
export function stripTags(html: string | null | undefined, max = 0): string {
  if (!html) return "";
  const text = htmlToText(html).replace(/\s+/g, " ").trim();
  return max > 0 && text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Normalizes text for search: lower case, no diacritics except å/ä/ö kept as-is, collapsed spaces. */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[éèêë]/g, "e")
    .replace(/[áàâ]/g, "a")
    .replace(/[üú]/g, "u")
    .replace(/[^\p{L}\p{N}@.+#\- ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isValidEmail(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i.test(value.trim());
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Text -> safe paragraphs of HTML (for AI/manual replies written as plain text). */
export function textToHtml(text: string): string {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((para) => `<p style="margin:0 0 14px;">${escapeHtml(para).replace(/\n/g, "<br/>")}</p>`)
    .join("");
}
