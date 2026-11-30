/**
 * Black Friday campaign (was Black Month; the code names and the /black-month URL are kept so links
 * and ads keep working) -- the ONE place campaign-specific copy and switches live.
 *
 * Turning the campaign off later:
 *   1. Set `BLACK_MONTH.active` to false. That alone:
 *      - restores the "Rea" label on product cards and product pages,
 *      - restores the previous announcement-bar messages,
 *      - removes the "3 för 2" info box and the bag campaign-price line on product pages,
 *      - makes /black-month return 404 (and drops it from the sitemap).
 *   2. In Jawhara admin: remove the "BLACK MONTH" item under Butik -> Menyer, and hide/remove the
 *      Black Month section under Butik -> Startsida (both are admin-editable data, not code).
 *   The Shopify/Supabase "Black Month" collection is left in place until removed manually.
 *
 * Every claim here was verified against the live store when written (2026-11-07):
 *   - "3 för 2": active automatic Shopify discount (buy 2, get 1 at 100 % off, lowest-priced item)
 *     scoped to the jewelry collections; the Jawhara cart drawer applies it automatically via
 *     lib/discounts.ts and Shopify checkout applies it automatically too.
 *   - Free shipping: Shopify delivery profile charges 0 kr for Sweden (and the EU) with no minimum
 *     order value; international zone is 299 kr -- hence "inom Sverige" in the copy below.
 * No countdowns, invented discounts or stock/sales claims anywhere.
 */
export const BLACK_MONTH = {
  active: true,
  name: "Black Friday",
  path: "/black-month",
  collectionHandle: "black-month",

  /** Product-card / product-page label for products with a compare-at price (replaces "Rea"). */
  saleLabel: "Black Friday",

  announcements: ["BLACK FRIDAY – UPPTÄCK VÅRA ERBJUDANDEN", "3 FÖR 2 PÅ ALLA SMYCKEN", "FRI FRAKT PÅ ALLA BESTÄLLNINGAR INOM SVERIGE"],

  threeForTwo: {
    heading: "3 FÖR 2 PÅ ALLA SMYCKEN",
    pdpHeading: "BLACK FRIDAY – 3 FÖR 2",
    body: "Köp 3 smycken och få det billigaste på köpet.",
    pdpBody: "Köp 3 smycken och få det billigaste på köpet. Rabatten dras automatiskt i varukorgen.",
  },

  /** Short line under the price on bag product pages (only shown when the product has a compare-at price). */
  bagPriceNote: "Black Friday-pris · Fri frakt inom Sverige",
  /** The offer ends at the end of 30 November (Swedish time): the red countdown under bagPriceNote counts down to this. */
  saleEndsAt: "2026-11-30T23:59:59+01:00",
  /** products.template_suffix values that identify a bag product page. */
  bagTemplateKeys: ["vaskor", "erbjudande-vaskor", "gift-sets"],

  page: {
    title: "BLACK FRIDAY",
    subtitle: "Våra mest sålda väskor och smycken till kampanjpriser – och 3 för 2 på alla smycken.",
    seoTitle: "Black Friday – väskor och smycken till kampanjpris",
    seoDescription: "Upptäck Jawharas Black Friday: våra mest sålda väskor och smycken till kampanjpriser, 3 för 2 på alla smycken och fri frakt inom Sverige.",
    /** Order on the page: best-selling bags first, then jewelry (see app/(storefront)/black-month/page.tsx). */
    bestBags: {
      heading: "Våra mest sålda väskor",
      intro: "Kundernas favoriter – nu till Black Friday-pris.",
      collectionHandle: "vaskor-och-tillbehor",
      limit: 12,
      buttonText: "Shoppa alla väskor",
      buttonHref: "/collections/vaskor-och-tillbehor",
    },
    jewelryOffers: {
      heading: "Smycken till kampanjpris",
      intro: "Armband, halsband, örhängen och ringar – nu till Black Friday-pris. Köp 3 och få det billigaste på köpet.",
      collectionHandle: "alla-smycken",
      limit: 12,
      buttonText: "Se alla smycken",
    },
    /** The next best-selling bags after the first section. */
    bagOffers: {
      heading: "Fler väskor till kampanjpris",
      limit: 12,
      buttonText: "Shoppa alla väskor",
      buttonHref: "/collections/vaskor-och-tillbehor",
    },
    moreJewelry: { heading: "Fler smycken att älska", collectionHandle: "alla-smycken", limit: 12, buttonText: "Visa fler smycken" },
    categories: {
      heading: "Shoppa efter kategori",
      handles: ["vaskor-och-tillbehor", "gift-sets", "armband", "halsband", "orhangen", "ringar"],
    },
  },
} as const;

/** Label for the "has a compare-at price" badge -- "Black Friday" during the campaign, "Rea" otherwise. */
export const SALE_LABEL: string = BLACK_MONTH.active ? BLACK_MONTH.saleLabel : "Rea";

/** Announcement-bar messages used when the campaign is off (the bar's previous content). */
export const DEFAULT_ANNOUNCEMENTS = ["3 FÖR 2 PÅ ALLA SMYCKEN!", "KÖP EN VÄSKA - FÅ EN PLÅNBOK", "FRI FRAKT!", "60 DAGARS GARANTI!"];

export const ANNOUNCEMENTS: readonly string[] = BLACK_MONTH.active ? BLACK_MONTH.announcements : DEFAULT_ANNOUNCEMENTS;
