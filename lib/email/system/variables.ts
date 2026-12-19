// {{variable}} substitution for admin-editable template text. A variable that has no value is
// replaced by its fallback (or removed together with a single leading space), so a customer never
// sees "{{firstName}}", "null" or "undefined". Values are escaped for HTML contexts.

import { escapeHtml } from "./format";

export type TemplateVars = Record<string, string | number | null | undefined>;

const VAR_RE = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g;

function clean(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s || s === "null" || s === "undefined" || s === "NaN") return null;
  return s;
}

/**
 * Replaces {{name}} and {{name|fallback}}. `mode: "html"` escapes values (for intro/outro HTML);
 * `mode: "text"` leaves them raw (subject, preheader, button labels -- plain-text contexts).
 */
export function fillVariables(template: string | null | undefined, vars: TemplateVars, mode: "html" | "text" = "text"): string {
  if (!template) return "";
  let out = template.replace(/(\s?)\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, (_m, space: string, name: string, fallback?: string) => {
    const value = clean(vars[name]) ?? clean(fallback);
    if (value === null) return "";
    return `${space}${mode === "html" ? escapeHtml(value) : value}`;
  });
  // "Hej ," -> "Hej," and "Hej !" -> "Hej!" when a name was removed.
  out = out.replace(/ +([,.!?])/g, "$1");
  return out;
}

/** The variable names a template text uses (for the admin editor's warnings). */
export function usedVariables(text: string | null | undefined): string[] {
  if (!text) return [];
  const names = new Set<string>();
  for (const m of text.matchAll(VAR_RE)) names.add(m[1]);
  return [...names];
}

/** Template text names a variable the template does not provide -- shown as a warning in admin. */
export function unknownVariables(text: string, allowed: string[]): string[] {
  return usedVariables(text).filter((v) => !allowed.includes(v));
}

/** Final guard on rendered output: no raw placeholders or "undefined"/"null" text nodes survive. */
export function assertCleanOutput(html: string, subject: string): string | null {
  if (/\{\{[^}]*\}\}/.test(html) || /\{\{[^}]*\}\}/.test(subject)) return "Oersatt variabel i mejlet";
  if (/>\s*(undefined|null|NaN)\s*</.test(html) || /\b(undefined|NaN)\b/.test(subject)) return "Tomt värde (undefined/null) i mejlet";
  if (/href="(undefined|null|)"/.test(html)) return "Trasig länk i mejlet";
  return null;
}
