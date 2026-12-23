// Allow-list sanitizer for admin-edited template HTML. Only simple text formatting survives:
// p, br, strong/b, em/i, u, ul/ol/li and links with http(s)/mailto hrefs (or a {{variable}}).
// Everything else -- scripts, styles, event handlers, images, iframes -- is removed. Inline style
// attributes are dropped too; the design system styles paragraphs itself.

const ALLOWED = new Set(["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "a"]);

export function sanitizeTemplateHtml(input: string | null | undefined): string {
  if (!input) return "";
  let s = String(input);
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript|head|title)[\s\S]*?<\/\1\s*>/gi, "");
  s = s.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (full, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase();
    const closing = full.startsWith("</");
    if (!ALLOWED.has(tag)) return "";
    if (closing) return `</${tag}>`;
    if (tag === "a") {
      const m = attrs.match(/href\s*=\s*("([^"]*)"|'([^']*)')/i);
      const href = (m?.[2] ?? m?.[3] ?? "").trim();
      const ok = /^(https?:\/\/|mailto:)/i.test(href) || /^\{\{\s*[a-zA-Z][a-zA-Z0-9_]*\s*\}\}$/.test(href);
      return ok ? `<a href="${href.replace(/"/g, "&quot;")}">` : "<a>";
    }
    if (tag === "br") return "<br/>";
    return `<${tag}>`;
  });
  return s.trim();
}

/** Plain text with no tags at all (subject, preheader, heading, button label). */
export function sanitizePlain(input: string | null | undefined, max = 300): string {
  if (!input) return "";
  return String(input).replace(/<[^>]*>/g, "").replace(/[\r\n]+/g, " ").trim().slice(0, max);
}
