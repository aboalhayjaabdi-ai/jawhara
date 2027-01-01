import { getProductFeedItems } from "@/lib/queries";
import { SITE_URL } from "@/lib/seo";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function stripHtml(html: string | null): string {
  if (!html) return "";
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

// Meta/Google cap custom_label_0 at 100 characters -- confirmed live (7 of 432 products, each in
// up to 10 collections, produced a 103-117 char joined string and Meta flagged every one of them
// as "value too long" on every feed upload). Packs as many whole handles as fit under that budget
// (shortest first, so a heavily-tagged product keeps the most labels rather than silently losing
// whichever handles happened to sort last) instead of ever emitting an invalid, truncated field.
const CUSTOM_LABEL_MAX_LENGTH = 100;
function buildCustomLabel0(handles: string[]): string {
  const sorted = [...handles].sort((a, b) => a.length - b.length);
  const kept: string[] = [];
  let length = 0;
  for (const handle of sorted) {
    const addedLength = kept.length === 0 ? handle.length : handle.length + 1; // +1 for the joining comma
    if (length + addedLength > CUSTOM_LABEL_MAX_LENGTH) continue;
    kept.push(handle);
    length += addedLength;
  }
  return kept.join(",");
}

/** "1699 kr": whole kronor, no decimals, no thousands separator. */
function formatKr(amount: number): string {
  return `${Math.round(amount)} kr`;
}

/**
 * Public, Google Shopping / Meta Catalog-compatible product feed -- RSS 2.0 with the standard
 * <g:*> namespace both platforms accept. Generated entirely from real, active Supabase product
 * data; needs no external credentials. Linked from the admin marketing settings page.
 */
export async function GET() {
  const items = await getProductFeedItems();

  const itemsXml = items
    .map((p) => {
      const link = `${SITE_URL}/products/${p.handle}`;
      const availability = p.available ? "in stock" : "out of stock";
      const onSale = p.compareAtPrice != null && p.compareAtPrice > p.price;
      // brand carries the discount text ("-49%") for the catalog ad template's "Varumärke" field --
      // every custom_label slot is already taken (see below). Rounded down so the ad never claims
      // more than the real discount. Meta requires a brand, so a product not on sale keeps "Jawhara".
      const brand = onSale
        ? `-${Math.floor(((p.compareAtPrice! - p.price) / p.compareAtPrice!) * 100)}%`
        : "Jawhara";
      const salePriceXml = onSale ? `<g:sale_price>${p.price.toFixed(2)} ${p.currency}</g:sale_price>` : "";
      const regularPrice = onSale ? p.compareAtPrice! : p.price;
      // Ready-made price texts for the catalog ad template ("329 kr" instead of Meta's own
      // "SEK329" formatting of price/sale_price): custom_label_1 = what the customer pays,
      // custom_label_2 = the ordinary price, only when on sale (the struck-through layer).
      const customLabel1 = formatKr(p.price);
      const customLabel2 = onSale ? formatKr(p.compareAtPrice!) : "";
      const description = stripHtml(p.descriptionHtml).slice(0, 5000);
      // Commerce Manager product-set rules match this with "Custom label 0" -> "Contains" ->
      // "<handle>", which selects a product that's in multiple collections for every matching set
      // (a single-value field couldn't).
      const customLabel0 = buildCustomLabel0(p.collectionHandles);
      // Ranked lists ("topp100-smycken": all-time best-selling jewellery) get their own field, so a
      // product set can always select them even when custom_label_0 is full for that product.
      // Always sent, "ingen" when the product is in no ranked list: Meta keeps a field's old value
      // when a later feed simply leaves it out, so a product taken out of its last "topp" collection
      // stayed in the product set (confirmed live: 25 removed bags still matched after a refresh).
      const customLabel3 = p.collectionHandles.filter((h) => h.startsWith("topp")).sort().join(",") || "ingen";
      // "smycke" only on products in the active 3-för-2 discount (jewellery). The catalog ad
      // template shows its "3 FÖR 2" text with the condition "Custom label 4" -> "is equal to" ->
      // "smycke", so bags and wallets never get it. Plain lowercase ASCII on purpose: "3 FÖR 2"
      // never matched in Meta's template condition. Empty when the discount is paused.
      const customLabel4 = p.threeForTwo ? "smycke" : "";

      return `
    <item>
      <g:id>${escapeXml(p.id)}</g:id>
      <title>${escapeXml(p.title)}</title>
      <description>${escapeXml(description || p.title)}</description>
      <link>${escapeXml(link)}</link>
      ${p.image ? `<g:image_link>${escapeXml(p.image)}</g:image_link>` : ""}
      <g:availability>${availability}</g:availability>
      <g:price>${regularPrice.toFixed(2)} ${p.currency}</g:price>
      ${salePriceXml}
      <g:condition>new</g:condition>
      <g:brand>${brand}</g:brand>
      <g:identifier_exists>false</g:identifier_exists>
      ${customLabel0 ? `<g:custom_label_0>${escapeXml(customLabel0)}</g:custom_label_0>` : ""}
      <g:custom_label_1>${customLabel1}</g:custom_label_1>
      ${customLabel2 ? `<g:custom_label_2>${customLabel2}</g:custom_label_2>` : ""}
      <g:custom_label_3>${escapeXml(customLabel3)}</g:custom_label_3>
      ${customLabel4 ? `<g:custom_label_4>${customLabel4}</g:custom_label_4>` : ""}
    </item>`;
    })
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Jawhara</title>
    <link>${SITE_URL}</link>
    <description>Jawhara produktflöde</description>${itemsXml}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // 1h previously meant an admin's collection/catalog edit could sit invisible to Meta's
      // crawler for up to an hour after a manual "Hämta nu" refresh -- confirmed live (a 70-product
      // collection change didn't show up in the canonical feed response until this cache expired,
      // same data appearing instantly on a cache-busted URL). 5 min matches this app's other
      // revalidate windows and keeps the feed cheap to serve without that lag.
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
