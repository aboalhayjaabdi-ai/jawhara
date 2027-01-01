# Third Shopify store (store3): checkout switch without exposing the site

Checkout moves from the second store (jawharashop) to a third store (`STORE3_SHOPIFY_STORE_DOMAIN`).
Strict requirement: the site's domain must not reach Shopify anywhere it is not technically required,
and Shopify must not be able to trace the checkout back to the site.

## How the site talks to store3

| Path | What Shopify receives |
| --- | --- |
| Cart sync (server, `lib/shopify/storefront.ts`) | Storefront API calls from Vercel's servers through the store's **Headless channel** storefront (the same channel the two earlier stores use): variant ids, quantities, discount code, the visible gift-line attribute `Smycke` and the hidden `_ref` (a bare UUID). Headers: `content-type`, the Headless **private** token (`Shopify-Storefront-Private-Token`), the buyer's IP (`Shopify-Storefront-Buyer-IP`, which Shopify sees in its checkout anyway; used for per-buyer bot protection and throttling), `user-agent: node`, `accept`, `accept-language: *`, `sec-fetch-mode: cors`. No `Origin`, no `Referer`, no site URL, no cookies. The Headless storefront's name shows in Shopify admin as the orders' sales channel, so give it a neutral name. |
| Redirect to checkout (browser) | A normal navigation to Shopify's `checkoutUrl`. The site sends `Referrer-Policy: same-origin`, so the browser sends no `Referer` header and `document.referrer` is empty in the checkout. The URL holds only Shopify's own cart token and key. |
| Tracking data | **None.** With store3 the site puts no `_fbp`/`_fbc`/visitor id/user agent/content ids on the Shopify cart. They are stored in Supabase (`checkout_attribution`, keyed by the cart token, only with marketing consent) and read back by the server-side Conversions API Purchase via the order's `cartToken`. |
| Checkout pixel | **None** installed in store3. Meta gets the Purchase from the server (CAPI) only. |
| Webhooks | **None** registered in store3: a webhook URL would point Shopify at the site. Orders come in through the existing pg_cron sweep every 5 minutes (`/api/cron/sync-orders`, which pulls from every configured store) plus the daily Vercel cron and the admin "Synka från Shopify" button. |
| Admin API (orders, fulfilments, discounts, invoices) | Server-to-server calls from Vercel. Manual invoices are tagged `admin-invoice` (not `jawhara-admin`). |
| Catalog in store3 | Minimal: handle, title, status, options, variants (price, compare-at price, SKU, taxable, inventory settings, weight). No descriptions, SEO, vendor, tags, product type, images or barcodes. Products have random 8-character handles (2026-12-11). Collections: only those a discount scopes to (the jewelry collections of "3 för 2"), with random 8-character titles and handles, on no channel; all others are deleted (`scrub-collections.ts`). The discount sync finds them by `collections.store3_shopify_collection_id`, not by handle. |

## Scripts (`scripts/store3-shopify/`, write only to store3)

```bash
SP=<scratch dir>
# 1. Source: read-only dump of the second store
SHOPIFY_ACTIVE_STORE=new npx tsx scripts/new-shopify/dump-old-store.ts $SP/shop2.json
# 2. Catalog (idempotent). Use the Headless channel once it is installed (see below).
npx tsx scripts/store3-shopify/import-catalog.ts $SP/shop2.json --publications=Headless
# 3. Verify against the source and against the site's own prices, write the id mapping
npx tsx scripts/store3-shopify/verify-and-map.ts $SP/shop2.json $SP/map3.json
# 4. Fill store3_shopify_product_id / store3_shopify_variant_id (dry run without --write)
npx tsx scripts/store3-shopify/fill-store3-ids.ts $SP/map3.json --write
# 5. Discounts, through the site's own discount sync
SHOPIFY_ACTIVE_STORE=store3 npx tsx scripts/store3-shopify/sync-discounts.ts
# 6. Sales channels: Headless only (run once the Headless token is verified; dry run without --write)
npx tsx scripts/store3-shopify/set-publications.ts --add="<Headless storefront name>" --remove="Online Store" --write
# 7. Shipping to Sweden (needs store currency SEK)
npx tsx scripts/store3-shopify/setup-sweden-shipping.ts --write
```

After the handle change, `import-catalog.ts` refuses to run (it matches by handle and would recreate
everything under the site's handles). Collections clean-up (dry run without `--write`):

```bash
npx tsx scripts/store3-shopify/scrub-collections.ts --write
```

Done 2026-12-11 (from a temporary admin page, since removed): 20 jewelry collections kept under random
names, 22 others deleted (bags incl. brand-named ones, campaigns, "Startsida", "META", ...). Details in
`audit_log` (`shopify.store3_collections`).

Vercel production also needs `STORE3_SHOPIFY_STOREFRONT_PRIVATE_TOKEN` (Headless private token,
sensitive). With it set the public token is not used.

## Switch / rollback

Switch: `SHOPIFY_ACTIVE_STORE=store3` on Vercel production, redeploy. Visitors' old carts (legacy ids without a
prefix) are ignored and a fresh store3 cart (`s3:` id) is made on the next sync.

Rollback: `SHOPIFY_ACTIVE_STORE=legacy` (the value before the switch), redeploy. Orders placed in store3 keep syncing as long as the
`STORE3_SHOPIFY_*` variables stay set (every configured store is swept).

Orders from the legacy store and the second store keep syncing, fulfilling and tracking in the store
they were placed in, as long as their `SHOPIFY_*` / `NEW_SHOPIFY_*` variables stay set.

## Product handles in store3 (2026-12-11)

Every product in store3 got a random handle (e.g. `edojov50`) instead of the site's readable one;
the full old/new list is in `docs/shopify-handles.csv`. Only the Shopify `handle` field changed:
product and variant ids are the same, and the site (its URLs, `products.handle`, the Meta/Google
feed, pixel/CAPI ids) was not touched. Nothing at runtime reads a store3 product handle (cart,
checkout, order sync and discounts use ids; the gift line uses a fixed variant id), but the one-off
scripts in `scripts/store3-shopify/` that match products by handle (`import-catalog.ts`,
`verify-and-map.ts`) would no longer match: do not re-run them against store3 without changing
that first. Read-only health check: `python3 scripts/monitoring/shopify-handle-check.py`.

## New products after the switch (2026-12-19)

Products added on the site later are created in store3 from admin: Inställningar → "Synka nya
produkter till Shopify" (`/admin/settings/shopify-synk`, `lib/shopify/store3-product-sync.ts`).
Same minimal catalog as above: title, status, one variant (price, compare-at price, SKU, inventory
settings), no description, vendor, tags, SEO, images or collections, published to the same sales
channels as the existing store3 products (Headless). Each gets a random-looking 8-character handle
(derived from the site's product uuid, so a rerun never duplicates). Only products without variants
are synced; others are listed as skipped.

2026-12-19: 164 new bags synced this way (no SKU or barcode, nothing mentioning the site); their
handles are appended to `docs/shopify-handles.csv`. The temporary API route used for that run was
removed.

2027-01-01: 38 more new bags (Siv to Juliana) synced the same way, through a temporary API route that
was removed right after; handles appended to `docs/shopify-handles.csv`. At that time no bag was in a
custom delivery profile in store3 (all in the default profile), so the bag-profile step moved nothing.

## Bags' delivery profile (2026-12-31)

Every bag (site collection "Väskor", handle `vaskor-och-tillbehor`) must be in store3's custom delivery profile with
the longer delivery time, not Shopify's default profile. Products made by Admin → Inställningar → Shopify-synk land in the
default profile, so `lib/shopify/store3-bag-profile.ts` moves bag variants to the custom profile that most bags are
already in (found each run, not stored). It runs right after the product sync, once an hour from `/api/cron/sync-orders`,
and from the button on the Shopify-synk page, which also lists bags in the wrong profile. It changes no rates, zones or
other products.
