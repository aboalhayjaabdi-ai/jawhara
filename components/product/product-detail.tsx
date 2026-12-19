"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useCartActions } from "@/components/cart/cart-provider";
import { isVariantAvailable } from "@/lib/inventory";
import { normalizeVariantTitle } from "@/lib/variant-title";
import type { ProductTemplateContent } from "@/lib/product-templates";
import type { VariantGallery } from "@/lib/queries";
import { addRecentlyViewed } from "@/lib/recently-viewed";
import { trackViewContent } from "@/lib/marketing/events";
import { BLACK_MONTH, SALE_LABEL } from "@/lib/campaign";
import { SaleCountdown } from "@/components/product/sale-countdown";
import type { ColorOption } from "@/lib/product-colors";
import { ProductGallery } from "@/components/product/product-gallery";
import { ReviewSubmitSection } from "@/components/product/review-submit-section";
import { BagSizeButton } from "@/components/product/bag-size-guide/bag-size-button";
import type { BagSizeSpec } from "@/lib/bag-size/spec";

type Variant = {
  id: string;
  title: string;
  sku: string | null;
  price: number;
  compare_at_price: number | null;
  option1: string | null;
  inventory_quantity: number;
  inventory_tracked: boolean;
  inventory_policy: string | null;
};

type Review = {
  rating: number;
  author_name: string | null;
  body: string | null;
  verified_buyer: boolean;
  photo_urls?: string[] | null;
  created_at: string;
  merchant_reply_body: string | null;
  merchant_reply_at: string | null;
};

function formatSek(amount: number) {
  return `${Math.round(amount)} kr`;
}

function stars(rating: number) {
  return "★".repeat(Math.round(rating)) + "☆".repeat(5 - Math.round(rating));
}

function decodeEntities(s: string): string {
  return s
    .replace(/&times;|&#215;/gi, "×")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

type SpecRow = { label: string; value: string; subRows?: { label: string; value: string }[] };

const SUB_LABEL_RE = /^([A-ZÅÄÖ][a-zA-ZåäöÅÄÖ]*)[:\s]+(\d.*)$/;

// Turns the ×/comma-split pieces of a "Mått:" value into {label, value} sub-rows, or returns null
// when there's nothing to structure (a single piece) or a piece can't be safely interpreted.
// Real bag listings sometimes drop the label on the third measurement ("Bredd 25 cm, Höjd 20 cm,
// 14 cm") -- when that trailing piece is bare and Bredd+Höjd are already present, it's always the
// missing Djup (confirmed against the source data), so it's inferred by position rather than left
// as an unlabeled, confusing trailing number.
function buildSubRows(subParts: string[]): { label: string; value: string }[] | null {
  if (subParts.length < 2) return null;
  const out: { label: string; value: string }[] = [];
  for (let i = 0; i < subParts.length; i++) {
    const m = subParts[i].match(SUB_LABEL_RE);
    if (m) {
      out.push({ label: m[1], value: m[2].trim() });
      continue;
    }
    const bareValue = /^\d.*$/.test(subParts[i]) ? subParts[i] : null;
    const haveLabels = out.map((o) => o.label);
    if (bareValue && i === subParts.length - 1 && haveLabels.includes("Bredd") && haveLabels.includes("Höjd") && !haveLabels.includes("Djup")) {
      out.push({ label: "Djup", value: bareValue.trim() });
      continue;
    }
    return null;
  }
  return out;
}

// Real product descriptions are plain, inconsistently-shaped HTML authored per category --
// rings/earrings are pure prose with no labels at all, while necklaces/bags/wallets/gift sets use
// "Label: value" lines (sometimes a compound "Mått: Bredd: X × Höjd: Y × Djup: Z"). This extracts
// whatever label/value structure is actually present and leaves everything else as plain text, so
// every one of the ~380 existing products renders safely without any content rewrite.
function parseSpecContent(html: string): { rows: SpecRow[]; freeText: string[] } {
  const paragraphs = html.split(/<\/p>/i).map((p) => p.replace(/<p[^>]*>/i, ""));
  const lines: string[] = [];
  for (const p of paragraphs) {
    for (const part of p.split(/<br\s*\/?>/i)) {
      const text = decodeEntities(part.replace(/<[^>]+>/g, "")).trim();
      if (text) lines.push(text);
    }
  }
  const labelRe = /^([A-ZÅÄÖ][a-zA-ZåäöÅÄÖ]*):\s*(.+)$/;
  const rows: SpecRow[] = [];
  const freeText: string[] = [];
  for (const line of lines) {
    const m = line.match(labelRe);
    if (!m) {
      freeText.push(line);
      continue;
    }
    const [, label, rest] = m;
    // Real "Mått:" values come in two shapes: "Bredd: 25 cm × Längd: 13 cm" (colon sub-labels) and
    // "Längd 22 cm, Bredd 12 cm, Djup 9 cm" (space-separated, comma-joined). Split on "×" (always
    // safe), a comma followed by a capitalized word (a new sub-label), or a comma straight after a
    // unit letter and before a bare digit ("cm, 14" -- a second, unlabeled measurement) -- never a
    // Swedish decimal comma like "22,5 cm", which sits directly between two digits with no letter
    // before it.
    const subParts = rest
      .split(/×|,\s*(?=[A-ZÅÄÖ])|(?<=[a-zA-Zåäö]),\s*(?=\d)/)
      .map((s) => s.trim())
      .filter(Boolean);
    rows.push({ label, value: rest, subRows: buildSubRows(subParts) ?? undefined });
  }
  return { rows, freeText };
}

// Real theme: blocks/product-inventory.liquid, threshold 10, show_inventory_quantity true.
// Untracked variants never show a quantity or low-stock warning -- just "I lager".
const INVENTORY_LOW_STOCK_THRESHOLD = 10;

function inventoryStatusText(v: Variant): string {
  if (!v.inventory_tracked) return "I lager";
  if (v.inventory_quantity > INVENTORY_LOW_STOCK_THRESHOLD) return "I lager";
  if (v.inventory_quantity > 0) return `${v.inventory_quantity} kvar`;
  if (v.inventory_policy === "CONTINUE") return "I lager";
  return "Slut i lager";
}

// Small monochrome icons for the trust-line grid below -- matched to each line's content by
// keyword rather than a new data field, so lib/product-templates.ts's existing trustLines
// (plain strings, already authored per category) need no schema change to get icons.
function TrustIcon({ text }: { text: string }) {
  const t = text.toLowerCase();
  const common = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true } as const;
  if (t.includes("retur") || t.includes("öppet köp") || t.includes("byte")) {
    return (
      <svg {...common}>
        <path d="M3 12a9 9 0 1 1 3 6.7" />
        <path d="M3 21v-5h5" />
      </svg>
    );
  }
  if (t.includes("frakt")) {
    return (
      <svg {...common}>
        <path d="M3 7h11v9H3z" />
        <path d="M14 10h4l3 3v3h-7z" />
        <circle cx="7" cy="19" r="1.6" />
        <circle cx="17.5" cy="19" r="1.6" />
      </svg>
    );
  }
  if (t.includes("klarna") || t.includes("betala")) {
    return (
      <svg {...common}>
        <rect x="2.5" y="5.5" width="19" height="13" rx="1.6" />
        <path d="M2.5 9.5h19" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M12 3l7 3v5c0 4.6-3 8.3-7 10-4-1.7-7-5.4-7-10V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}

// Icon badges for the USP grid below -- matched to each item's own heading/body text by keyword,
// same approach as TrustIcon, so content.uspBlock (plain strings, authored per category) needs no
// schema change to get icons.
function UspIcon({ text }: { text: string }) {
  const t = text.toLowerCase();
  const common = { width: 26, height: 26, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.4, "aria-hidden": true } as const;
  if (t.includes("vatten")) {
    return (
      <svg {...common}>
        <path d="M12 3c-4 5-7 8.8-7 12.5a7 7 0 0 0 14 0C19 11.8 16 8 12 3z" />
      </svg>
    );
  }
  if (t.includes("byte") || t.includes("retur")) {
    return (
      <svg {...common}>
        <path d="M3 12a9 9 0 1 1 3 6.7" />
        <path d="M3 21v-5h5" />
      </svg>
    );
  }
  if (t.includes("kvalit") || t.includes("premium") || t.includes("material")) {
    return (
      <svg {...common}>
        <path d="M6 3h12l4 6-10 12L2 9z" strokeLinejoin="round" />
        <path d="M2 9h20" />
      </svg>
    );
  }
  if (t.includes("garanti")) {
    return (
      <svg {...common}>
        <path d="M12 3l7 3v5c0 4.6-3 8.3-7 10-4-1.7-7-5.4-7-10V6z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M12 3l1.5 6L20 10l-6.5 1L12 17l-1.5-6L4 10l6.5-1z" />
    </svg>
  );
}

// Small, recognizable payment-method badges in each brand's own color, matching the reference
// layout's real icon row rather than a flat monochrome text-pill list.
function PaymentBadges() {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
      <span className="flex h-6 items-center rounded-[3px] bg-[#FFB3C7] px-2 text-[11px] font-bold text-black">Klarna</span>
      <span className="flex h-6 items-center rounded-[3px] bg-[#1A1F71] px-2 text-[11px] font-bold italic text-white">VISA</span>
      <span className="relative flex h-6 w-10 items-center justify-center rounded-[3px] border border-line bg-white">
        <span className="absolute left-[9px] h-3.5 w-3.5 rounded-full bg-[#EB001B]" />
        <span className="absolute left-[15px] h-3.5 w-3.5 rounded-full bg-[#F79E1B] mix-blend-multiply" />
      </span>
      <span className="flex h-6 items-center gap-1 rounded-[3px] bg-black px-2 text-[11px] font-semibold text-white">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.84M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.05 3.19-.7.85-1.87 1.51-3.02 1.42-.15-1.15.41-2.35 1.13-3.11z" />
        </svg>
        Pay
      </span>
      <span className="flex h-6 items-center gap-1 rounded-[3px] border border-line bg-white px-2 text-[11px] font-semibold text-[#3c4043]">
        <span
          className="flex h-3.5 w-3.5 items-center justify-center rounded-full"
          style={{ background: "conic-gradient(#4285F4 0deg 90deg, #34A853 90deg 180deg, #FBBC05 180deg 270deg, #EA4335 270deg 360deg)" }}
        >
          <span className="flex h-2.5 w-2.5 items-center justify-center rounded-full bg-white text-[8px] font-bold text-[#4285F4]">G</span>
        </span>
        Pay
      </span>
    </div>
  );
}

function AccordionRow({
  heading,
  body,
  children,
  defaultOpen = false,
  index,
}: {
  heading: string;
  body?: string;
  children?: React.ReactNode;
  defaultOpen?: boolean;
  /** When set, renders a "01 "-style number prefix before the heading, matching the reference's
   * numbered section headers. Omitted for FAQ rows, which aren't numbered there. */
  index?: number;
}) {
  return (
    <details className="group border-b border-line py-5" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between text-[13px] font-medium uppercase tracking-[0.14em]">
        <span>
          {index != null && <span className="mr-3 text-[11px] tracking-normal text-muted">{String(index).padStart(2, "0")}</span>}
          {heading}
        </span>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="shrink-0 transition-transform group-open:rotate-180" aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="mt-4 border-t-2 border-fg pt-4 text-[13px] leading-7 text-muted [&_p]:mb-2">
        {children ?? (body != null && <div dangerouslySetInnerHTML={{ __html: body }} />)}
      </div>
    </details>
  );
}

// hideFreeText: the product's own prose is shown up top instead (see ProductDetail) -- only the
// label/value rows stay in the accordion.
function SpecTable({ html, hideFreeText = false }: { html: string; hideFreeText?: boolean }) {
  const { rows, freeText } = useMemo(() => parseSpecContent(html), [html]);
  return (
    <>
      {!hideFreeText &&
        freeText.map((t, i) => (
          <p key={i}>{t}</p>
        ))}
      {rows.length > 0 && (
        <div className="divide-y divide-line">
          {rows.map((r, i) => (
            <div key={`${r.label}-${i}`} className="py-5 first:pt-0">
              <div className="flex items-baseline justify-between gap-4">
                <span className="shrink-0 whitespace-nowrap text-[11px] tracking-[0.14em] text-muted uppercase">{r.label}</span>
                {!r.subRows && <span className="overflow-x-auto whitespace-nowrap text-right text-[15px]">{r.value}</span>}
              </div>
              {r.subRows && (
                // Always one row, however many sub-measurements there are -- never wraps to a
                // second line, however narrow the screen.
                <div className="mt-3 grid gap-3 sm:gap-6" style={{ gridTemplateColumns: `repeat(${r.subRows.length}, minmax(0, 1fr))` }}>
                  {r.subRows.map((sr, j) => (
                    <div key={`${sr.label}-${j}`} className="min-w-0">
                      <div className="whitespace-nowrap text-[10.5px] tracking-[0.12em] text-muted uppercase">{sr.label}</div>
                      <div className="mt-1 overflow-x-auto whitespace-nowrap text-[15px] text-fg">{sr.value}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function ProductDetail({
  productId,
  title,
  handle,
  status,
  descriptionHtml,
  images,
  variants,
  sizeOptions,
  reviews,
  content,
  relatedProducts,
  complementaryProducts,
  variantImageIndex,
  variantGallery,
  giftPromoEligible,
  threeForTwoEligible,
  promoBox = null,
  salePriceNote = null,
  colorOptions = null,
  bagSize = null,
}: {
  // products.id -- same id the Meta/Google feed uses as g:id, needed so ViewContent/AddToCart
  // content_ids actually match a real catalog item instead of a variant id the catalog has no
  // entry for (the catalog is product-level, not variant-level).
  productId: string;
  title: string;
  handle: string;
  status: string;
  descriptionHtml: string | null;
  images: string[];
  variants: Variant[];
  sizeOptions: string[];
  reviews: Review[];
  /** Resolved by the server-component parent (app/(storefront)/products/[handle]/page.tsx) via
   * the now-async, DB-backed getProductTemplateContent -- this client component can no longer
   * call that directly. */
  content: ProductTemplateContent | null;
  relatedProducts: React.ReactNode;
  /** "Passar med" -- manually curated, separate from relatedProducts' automatic recommendations. */
  complementaryProducts: React.ReactNode;
  /** Real per-variant image links (Shopify's own variant.image), keyed by variant id. */
  variantImageIndex: Record<string, number>;
  /** Set for products tagged "galleri-per-variant" (e.g. Noélle Mini): the gallery then shows only
   * the selected variant's photo first, followed by the shared photos -- see getProductByHandle. */
  variantGallery: VariantGallery | null;
  /** Resolved server-side by the parent page via lib/queries.ts's isEligibleForGiftPromo --
   * whether this product is on the buy side of the live "Valfritt Smycke" discount (buy a bag,
   * get any piece of jewelry free). Gates the whole offer box (content.offerMessage), since some products share the
   * same display template without being discount-eligible. */
  giftPromoEligible: boolean;
  /** Resolved server-side by the parent page via lib/queries.ts's isEligibleForThreeForTwo --
   * same real, live "3 för 2" collection scope the grid cards (ProductCard) use, so the badge
   * keeps showing on this product's own page instead of disappearing on click, matching "Rea". */
  threeForTwoEligible: boolean;
  /** Campaign info box shown just under the price (e.g. Black Month "3 för 2" on eligible jewelry).
   * Decided server-side by the parent page from lib/campaign.ts; null renders nothing. */
  promoBox?: { heading: string; body: string } | null;
  /** Short line under the price, only rendered while the selected variant has a compare-at price
   * (e.g. "Black Month-pris · Fri frakt inom Sverige" on bags). */
  salePriceNote?: string | null;
  /** The same model in other colours (lib/product-colors.ts), each its own product page. */
  colorOptions?: ColorOption[] | null;
  /** Real bag measurements for the 3D size guide (lib/bag-size/spec.ts), resolved server-side.
   * null (non-bags, or bags without unambiguous Bredd/Höjd/Djup) renders no button. The 3D code
   * itself is a lazily loaded chunk, fetched only when the guide is opened. */
  bagSize?: BagSizeSpec | null;
}) {
  // With a per-variant gallery, land on the color whose photo the collection cards show (position
  // 0) rather than simply the first variant in the list.
  const [selectedOption, setSelectedOption] = useState<string | null>(() => {
    const defaultVariant = variantGallery ? variants.find((v) => v.id === variantGallery.defaultVariantId) : undefined;
    return defaultVariant?.option1 ?? sizeOptions[0] ?? null;
  });
  const { addItem } = useCartActions();

  // A description with both its own prose and "Label: value" spec rows (e.g. the bags added in
  // Dec 2026) shows the prose up top in place of the category intro, and only the rows under
  // Specifikationer. Descriptions that are only prose (rings, earrings) or only rows (older bags)
  // render exactly as before.
  const topDescription = useMemo(() => {
    if (!descriptionHtml) return [];
    const { rows, freeText } = parseSpecContent(descriptionHtml);
    return rows.length > 0 ? freeText : [];
  }, [descriptionHtml]);

  const variant = useMemo(() => {
    if (!sizeOptions.length) return variants[0];
    return variants.find((v) => v.option1 === selectedOption) ?? variants[0];
  }, [variants, selectedOption, sizeOptions.length]);

  // Per-variant gallery: selected color's photo at position 0, then the shared photos exactly as
  // before. Otherwise the full gallery, jumping to the selected variant's own photo.
  const galleryImages = useMemo(() => {
    if (!variantGallery) return images;
    const own = (variant && variantGallery.imageByVariantId[variant.id]) ?? variantGallery.imageByVariantId[variantGallery.defaultVariantId];
    return own ? [own, ...variantGallery.sharedImages] : images;
  }, [variantGallery, variant, images]);
  const galleryJumpIndex = variant && !variantGallery ? variantImageIndex[variant.id] : undefined;

  const onSale = variant?.compare_at_price != null && variant.compare_at_price > variant.price;
  const savePercent = onSale ? Math.round((1 - variant!.price / variant!.compare_at_price!) * 100) : 0;
  const avgRating = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : null;

  useEffect(() => {
    if (!variant) return;
    addRecentlyViewed({
      id: productId,
      title,
      handle,
      image: images[0] ?? null,
      price: variant.price,
      compareAtPrice: variant.compare_at_price,
      sku: variant.sku,
      available: isVariantAvailable(
        { productStatus: status, inventoryTracked: variant.inventory_tracked, inventoryPolicy: variant.inventory_policy, inventoryQuantity: variant.inventory_quantity },
        1
      ),
      quickAddVariantId: variants.length === 1 ? variants[0].id : null,
      // Recently-viewed is a flattened point-in-time snapshot (see lib/recently-viewed.ts) --
      // multi-variant quick-add there is out of scope for this round, same as before.
      variants: [],
      threeForTwo: threeForTwoEligible,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle]);

  useEffect(() => {
    if (!variant) return;
    trackViewContent({ id: productId, title, price: variant.price, currency: "SEK", productHandle: handle });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, variant?.id]);

  return (
    <div className="mx-auto max-w-[1328px] px-6 py-7 lg:px-14">
      <div className="mb-3 text-xs text-muted">
        <a href="/">Hem</a> / {title}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_440px] lg:gap-16">
        <div className="relative -mx-6 lg:mx-0">
          <ProductGallery key={variantGallery ? variant?.id : undefined} images={galleryImages} title={title} layout={content?.galleryLayout ?? "carousel"} jumpToIndex={galleryJumpIndex} />
          {onSale && (
            <div className="absolute left-4 top-4 z-10 bg-fg px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-bg">
              {SALE_LABEL}
            </div>
          )}
          {(savePercent > 0 || threeForTwoEligible) && (
            // Right-hand corner: red "Spara 52%" (opposite the campaign label), then 3 för 2 under it.
            <div className="absolute right-4 top-4 z-10 flex flex-col items-end gap-1">
              {savePercent > 0 && (
                <div className="bg-[#d93a32] px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-white">Spara {savePercent}%</div>
              )}
              {threeForTwoEligible && (
                <div className="bg-fg px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-bg">3 för 2</div>
              )}
            </div>
          )}
        </div>

        <div>
          <h1 className="text-[30px]">{title}</h1>
          {variant?.sku && <div className="mt-1.5 text-xs text-muted">{variant.sku}</div>}
          {avgRating != null && (
            <button
              type="button"
              onClick={() => document.getElementById("recensioner")?.scrollIntoView({ behavior: "smooth" })}
              className="mt-2.5 flex items-center gap-2"
            >
              <span className="text-xs">{stars(avgRating)}</span>
              <span className="text-xs text-muted underline">
                {avgRating.toFixed(1)} ({reviews.length} {reviews.length === 1 ? "recension" : "recensioner"})
              </span>
            </button>
          )}
          {variant && (
            <div className="mt-4 flex items-baseline gap-2">
              <span className="text-xl font-semibold">{formatSek(variant.price)}</span>
              {onSale && <span className="text-sm text-muted line-through">{formatSek(variant.compare_at_price!)}</span>}
            </div>
          )}
          {variant && onSale && salePriceNote && (
            <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{salePriceNote}</p>
          )}

          {promoBox && (
            <div className="mt-5 border border-line bg-[#f7f7f7] px-4 py-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em]">{promoBox.heading}</div>
              <p className="mt-1.5 text-[13px] leading-5 text-muted">{promoBox.body}</p>
            </div>
          )}

          {/* Red countdown to the end of the campaign on every product with a campaign price: under the
              3 för 2 box on jewelry, under the price line on bags. */}
          {BLACK_MONTH.active && (onSale || promoBox) && (
            <div className={promoBox ? "mt-2.5" : ""}>
              <SaleCountdown endsAt={BLACK_MONTH.saleEndsAt} />
            </div>
          )}

          {topDescription.length > 0 ? (
            topDescription.map((t, i) => (
              <p key={i} className="mt-4 text-sm leading-6 text-muted">
                {t}
              </p>
            ))
          ) : (
            content?.introParagraph && <p className="mt-4 text-sm leading-6 text-muted">{content.introParagraph}</p>
          )}

          {colorOptions && (
            <div className="mt-8">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">
                Färg — {colorOptions.find((c) => c.current)?.color}
              </div>
              <div className="flex flex-wrap gap-2.5">
                {colorOptions.map((c) => (
                  <Link
                    key={c.handle}
                    href={`/products/${c.handle}`}
                    // Replaces the current history entry instead of adding one, so the browser's back
                    // button returns to wherever the visitor came from (collection, start page), not
                    // through every colour they looked at.
                    replace
                    scroll={false}
                    aria-label={c.color}
                    aria-current={c.current ? "true" : undefined}
                    title={c.color}
                    className={`btn-fx relative h-14 w-14 overflow-hidden border bg-[#f0efeb] ${c.current ? "border-fg" : "border-line"}`}
                  >
                    {c.image && <Image src={c.image} alt={c.color} fill sizes="56px" className="object-contain p-1" />}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {sizeOptions.length > 1 && (
            <div className="mt-8">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">
                Storlek — {selectedOption} vald
              </div>
              <div className="flex flex-wrap gap-2.5">
                {sizeOptions.map((opt) => (
                  <button
                    key={opt}
                    onClick={() => setSelectedOption(opt)}
                    className={`btn-fx flex h-11 min-w-11 items-center justify-center border px-3.5 text-xs ${
                      opt === selectedOption ? "border-fg bg-fg text-bg" : "border-line"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {content?.sizeGuideHref && (
            <Link href={content.sizeGuideHref} className="mt-3 inline-block border-b border-fg text-xs font-semibold">
              Storlekstabell
            </Link>
          )}

          {bagSize && <BagSizeButton spec={bagSize} title={title} image={galleryImages[0] ?? null} />}

          {/* The whole offer box (not just its link) is hidden on products that aren't in the live
              "Valfritt Smycke" discount -- the box would otherwise promise a deal checkout won't give. */}
          {content?.offerMessage && giftPromoEligible && (
            <div className="relative mt-6 border border-line p-1">
              <div className="border border-line/60 bg-[#f7f7f7] p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-muted">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                        <rect x="3" y="8" width="18" height="4" rx="1" />
                        <path d="M12 8v13" />
                        <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                        <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
                      </svg>
                      Erbjudande
                    </div>
                    <div className="mt-3 text-xl font-medium uppercase leading-tight tracking-[0.04em] sm:text-2xl">
                      {content.offerMessage.heading}
                    </div>
                  </div>
                  {content.offerMessage.image && (
                    <div className="relative -my-2 h-24 w-24 shrink-0 sm:h-28 sm:w-28">
                      <Image src={content.offerMessage.image} alt="" fill className="object-contain" sizes="112px" />
                    </div>
                  )}
                </div>
                <p className="mt-4 text-sm leading-7 text-muted">{content.offerMessage.body}</p>
                {content.offerMessage.href && (
                  <Link
                    href={content.offerMessage.href}
                    className="btn-fx mt-5 flex h-12 w-full max-w-xs items-center justify-center gap-2 border border-fg text-xs font-semibold uppercase tracking-[0.18em]"
                  >
                    Välj ditt smycke
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                      <path d="M5 12h14" />
                      <path d="M13 6l6 6-6 6" />
                    </svg>
                  </Link>
                )}
              </div>
            </div>
          )}

          {content?.showInventoryStatus && variant && status === "active" && (
            <div className="mt-3 flex items-center gap-1.5 text-xs text-muted">
              <span
                className={`h-1.5 w-1.5 rounded-full ${inventoryStatusText(variant) === "Slut i lager" ? "bg-rose-600" : "bg-emerald-600"}`}
                aria-hidden
              />
              {inventoryStatusText(variant)}
            </div>
          )}

          <button
            onClick={() =>
              variant &&
              addItem({
                productId,
                variantId: variant.id,
                productHandle: handle,
                title,
                variantTitle: normalizeVariantTitle(variant.title) ?? "",
                price: variant.price,
                compareAtPrice: variant.compare_at_price,
                image: (variantGallery ? galleryImages[0] : images[galleryJumpIndex ?? 0]) ?? null,
              })
            }
            disabled={!variant || !isVariantAvailable({ productStatus: status, inventoryTracked: variant.inventory_tracked, inventoryPolicy: variant.inventory_policy, inventoryQuantity: variant.inventory_quantity }, 1)}
            className="btn-fx mt-7 flex h-14 w-full items-center justify-center gap-2 bg-fg text-xs font-semibold uppercase tracking-widest text-bg disabled:opacity-40"
          >
            {variant && isVariantAvailable({ productStatus: status, inventoryTracked: variant.inventory_tracked, inventoryPolicy: variant.inventory_policy, inventoryQuantity: variant.inventory_quantity }, 1) ? (
              <>
                Lägg till i varukorgen
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M5 12h14" />
                  <path d="M13 6l6 6-6 6" />
                </svg>
              </>
            ) : (
              "Slut i lager"
            )}
          </button>

          <PaymentBadges />

          <p className="mt-2.5 text-center text-[11px] text-muted">Frakt och skatter ingår.</p>

          {content?.trustLines && (
            <div className="mt-5 grid grid-cols-2 border border-line">
              {content.trustLines.map((line, i) => (
                <div
                  key={line}
                  className={`flex flex-col items-center gap-1.5 px-2 py-3.5 text-center ${i % 2 === 1 ? "border-l border-line" : ""} ${i >= 2 ? "border-t border-line" : ""}`}
                >
                  <TrustIcon text={line} />
                  <span className="text-[10.5px] leading-4 text-muted">{line}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-10 border-t border-line">
            {descriptionHtml && (
              <AccordionRow heading={content?.descriptionHeading ?? "Beskrivning"} defaultOpen index={1}>
                <SpecTable html={descriptionHtml} hideFreeText={topDescription.length > 0} />
              </AccordionRow>
            )}
            {content?.accordionRows.map((row, i) => (
              <AccordionRow key={row.heading} heading={row.heading} body={row.body} index={i + 2} />
            ))}
          </div>
        </div>
      </div>

      <div id="recensioner" className="mt-16 border-t border-line pt-16">
        <div className="max-w-[760px]">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">Recensioner</div>
          <h2 className="mt-2.5 text-[26px]">Vad kunder säger</h2>
          {avgRating != null && (
            <div className="mt-5 flex items-center gap-3">
              <span className="text-xl">{stars(avgRating)}</span>
              <span className="text-sm text-muted">
                {avgRating.toFixed(1)} av 5 — {reviews.length} {reviews.length === 1 ? "recension" : "recensioner"}
              </span>
            </div>
          )}
          {reviews.length === 0 && <p className="mt-5 text-sm text-muted">Bli först med att recensera den här produkten.</p>}

          <Suspense fallback={null}>
            <ReviewSubmitSection productId={productId} />
          </Suspense>

          {reviews.length > 0 &&
            reviews.map((r, i) => (
              <div key={i} className="mt-6 border-t border-line pt-6">
                <div className="text-xs tracking-wide">{stars(r.rating)}</div>
                {r.body && <p className="mt-3 text-sm leading-6">&ldquo;{r.body}&rdquo;</p>}
                {Array.isArray(r.photo_urls) && r.photo_urls.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.photo_urls.map((url) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt="Kundens bild" loading="lazy" className="h-20 w-20 border border-line object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">
                  {r.author_name ?? "Anonym"}
                  {r.verified_buyer && " · Verifierat köp"}
                </div>
                {r.merchant_reply_body && (
                  <div className="mt-4 border-l-2 border-line pl-4">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted">Svar från Jawhara</div>
                    <p className="mt-2 text-sm leading-6">{r.merchant_reply_body}</p>
                  </div>
                )}
              </div>
            ))}
        </div>
      </div>

      {content?.uspBlock && (
        <div className="mt-16 border-t border-line pt-14">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {content.uspBlock.map((item) => (
              <div key={item.heading} className="flex flex-col items-center border border-line bg-[#f7f7f7] px-5 py-9 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-bg">
                  <UspIcon text={`${item.heading} ${item.body}`} />
                </div>
                <div className="mt-5 text-sm font-semibold uppercase tracking-wide">{item.heading}</div>
                <p className="mt-2.5 text-xs leading-6 text-muted">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Suspense boundaries so these slower, separate async recommendation queries never hold up
          the main product content (title/price/gallery/buy button/description/reviews) from
          streaming to the browser first -- they pop in afterward instead of blocking the response. */}
      <Suspense fallback={null}>{complementaryProducts}</Suspense>

      <Suspense fallback={null}>{relatedProducts}</Suspense>

      {content?.faq && (
        <div className="mt-16 border-t border-line pt-14">
          <h2 className="text-[26px]">Vanliga frågor</h2>
          <div className="mt-6 max-w-[760px]">
            {content.faq.map((item, i) => (
              <AccordionRow key={item.question} heading={item.question} body={`<p>${item.answer}</p>`} defaultOpen={i === 0} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
