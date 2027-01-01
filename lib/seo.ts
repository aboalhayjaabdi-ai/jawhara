// Shared SEO building blocks for the storefront: the one canonical site origin, the default share
// image, meta-description helpers and which collections are kept out of search engines.

/**
 * The live site answers on https://www.jawhara.se -- the bare domain only 308-redirects there. So
 * every absolute URL handed to search engines (canonical tags, sitemap, robots.txt, product feed)
 * must be the www origin, whatever NEXT_PUBLIC_SITE_URL happens to say: a canonical/sitemap URL
 * that itself redirects tells Google to index the "wrong" host.
 */
export function normalizeSiteUrl(raw: string | undefined): string {
  const url = (raw && raw.trim()) || "https://www.jawhara.se";
  return url.replace(/\/+$/, "").replace(/^(https?:\/\/)jawhara\.se(?=$|[:/])/i, "$1www.jawhara.se");
}

export const SITE_URL = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);

export const SITE_NAME = "Jawhara";
export const DEFAULT_TITLE = "Jawhara – smycken, väskor och accessoarer";
export const DEFAULT_DESCRIPTION =
  "Handla smycken, väskor och plånböcker hos Jawhara – armband, halsband, ringar och örhängen i guld, silver och roséguld.";
/** Used wherever a page has no image of its own (home, collections, content pages). */
export const DEFAULT_OG_IMAGE = { url: "/brand/hero1-desktop.png", width: 1672, height: 941, alt: "Jawhara" };

export function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Cut to at most `max` characters on a word boundary (meta descriptions show ~155-160). */
export function clip(text: string, max = 160): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const atSpace = cut.lastIndexOf(" ");
  return `${(atSpace > max * 0.6 ? cut.slice(0, atSpace) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

/**
 * Collections that exist only for ads, product feeds or internal lists (or are an older duplicate
 * of a real category): reachable by URL, but never offered to search engines -- not in the
 * sitemap, and "noindex, follow" on the page itself. `-copy` collections hold exactly the same
 * products as their original, so they point their canonical there instead.
 */
const INTERNAL_COLLECTION_HANDLES = new Set([
  "ads-1",
  "meta",
  "meta-vaskor",
  "topp-vaskor-smycken",
  "topp100-smycken",
  "bastsaljare-1",
  "nyheter-2",
  "klover-armband-1",
]);

export function isInternalCollection(handle: string): boolean {
  return INTERNAL_COLLECTION_HANDLES.has(handle) || handle.endsWith("-copy");
}

/** "armband-copy" -> "armband": the real category a duplicate collection copies, if any. */
export function canonicalCollectionHandle(handle: string): string {
  return handle.endsWith("-copy") ? handle.slice(0, -"-copy".length) : handle;
}

/** Serialises JSON-LD for a <script type="application/ld+json"> tag, safe against "</script>". */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

type OgImage = string | { url: string; width?: number; height?: number; alt?: string };

/**
 * A page's full Open Graph block. Next.js replaces (not merges) the layout's openGraph as soon as a
 * page sets its own, so every page that sets one goes through here to keep site name, locale and a
 * share image; pages that set none would otherwise share the layout's generic og:title.
 */
export function openGraphFor({ title, description, path, images }: { title: string; description?: string; path: string; images?: OgImage[] }) {
  return {
    title,
    description,
    url: path,
    siteName: SITE_NAME,
    locale: "sv_SE",
    type: "website" as const,
    images: images && images.length > 0 ? images : [DEFAULT_OG_IMAGE],
  };
}
