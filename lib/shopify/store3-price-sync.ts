import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";
import { storeConfig } from "@/lib/shopify/stores";

// Price sync to the checkout store (store3). The cart's price check (components/cart/cart-provider.tsx)
// blocks checkout when Shopify's price differs from the site's, so a price changed in Supabase must
// reach store3 too. Only price and compare-at price are sent, by the store3 ids already stored on
// the variant: no handles, titles, URLs or anything else that could tie store3 to the site
// (docs/store3-shopify-switch.md). Variants whose price differs from what was last sent
// (store3_synced_price / store3_synced_compare_at, migration 0082) are sent; the columns are
// updated once Shopify accepts. Runs after a price is saved in admin and from the 5-minute cron.

if (typeof window !== "undefined") {
  throw new Error("lib/shopify/store3-price-sync.ts must never be imported into client code");
}

type Row = {
  id: string;
  price: number | string | null;
  compare_at_price: number | string | null;
  store3_shopify_variant_id: string;
  store3_synced_price: number | string | null;
  store3_synced_compare_at: number | string | null;
  products: { store3_shopify_product_id: string | null } | { store3_shopify_product_id: string | null }[] | null;
};

export type PriceSyncReport = { pending: number; synced: number; failed: { variantId: string; error: string }[]; skipped?: string };

const money = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v).toFixed(2));

export function store3Configured(): boolean {
  const c = storeConfig("store3");
  return !!(c.domain && c.clientId && c.clientSecret);
}

/** Sends changed prices to store3. `productIds` limits it to those products (after an admin save). Never throws. */
export async function syncPricesToStore3(opts: { productIds?: string[]; limit?: number } = {}): Promise<PriceSyncReport> {
  if (!store3Configured()) return { pending: 0, synced: 0, failed: [], skipped: "store3 är inte konfigurerad" };
  try {
    let q = supabaseService
      .from("product_variants")
      .select("id, price, compare_at_price, store3_shopify_variant_id, store3_synced_price, store3_synced_compare_at, products!inner(store3_shopify_product_id)")
      .not("store3_shopify_variant_id", "is", null)
      .limit(5000);
    if (opts.productIds?.length) q = q.in("product_id", opts.productIds);
    const { data, error } = await q;
    if (error) throw new Error(error.message);

    const changed = ((data ?? []) as Row[]).filter(
      (v) => money(v.price) !== null && (money(v.price) !== money(v.store3_synced_price) || money(v.compare_at_price) !== money(v.store3_synced_compare_at)),
    );
    const byProduct = new Map<string, Row[]>();
    for (const v of changed) {
      const p = Array.isArray(v.products) ? v.products[0] : v.products;
      if (!p?.store3_shopify_product_id) continue;
      byProduct.set(p.store3_shopify_product_id, [...(byProduct.get(p.store3_shopify_product_id) ?? []), v]);
    }

    const report: PriceSyncReport = { pending: changed.length, synced: 0, failed: [] };
    let done = 0;
    for (const [productId, variants] of byProduct) {
      if (opts.limit && done >= opts.limit) break;
      done++;
      try {
        const res = await shopifyGraphQL<any>(
          `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
            productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
          }`,
          { productId, variants: variants.map((v) => ({ id: v.store3_shopify_variant_id, price: money(v.price), compareAtPrice: money(v.compare_at_price) })) },
          "store3",
        );
        const errs = res.productVariantsBulkUpdate?.userErrors ?? [];
        if (errs.length) throw new Error(errs.map((e: any) => e.message).join("; "));
        for (const v of variants) {
          await supabaseService.from("product_variants").update({ store3_synced_price: v.price, store3_synced_compare_at: v.compare_at_price }).eq("id", v.id);
          report.synced++;
        }
      } catch (err) {
        for (const v of variants) report.failed.push({ variantId: v.id, error: (err as Error).message });
      }
    }
    return report;
  } catch (err) {
    return { pending: 0, synced: 0, failed: [{ variantId: "-", error: (err as Error).message }] };
  }
}
