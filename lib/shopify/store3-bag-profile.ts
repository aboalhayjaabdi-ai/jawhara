import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";
import { store3Configured } from "@/lib/shopify/store3-price-sync";

// Bags in the checkout store (store3) get the longer delivery time through their weight. Shipping
// in store3 is set up in Shopify admin under Markets → Sweden as two weight-based rates, both
// "PostNord Hemleverans" and free: 0–2 kg with the shorter transit time (jewelry) and 2 kg and up
// with the longer one (bags). So every bag variant must weigh at least 2 kg; this sets BAG_WEIGHT_KG
// on those that don't. Products created by the "Synka nya produkter till Shopify" button
// (store3-product-sync.ts) are created with weight 0, so new bags need this. It runs right after the
// product sync, once an hour from the sync-orders cron and from a button on the Shopify-synk page.
//
// Bags = the site's collection "Väskor" (handle vaskor-och-tillbehor), the same collection the
// site's own delivery times use (delivery_time_rules). Nothing else is changed: only the weight of
// bag variants, never rates, zones or other products.

if (typeof window !== "undefined") {
  throw new Error("lib/shopify/store3-bag-profile.ts must never be imported into client code");
}

const BAG_COLLECTION_HANDLE = "vaskor-och-tillbehor";
/** The lower bound of store3's longer weight-based rate. */
export const BAG_MIN_WEIGHT_KG = 2;
/** The weight set on bags (the one the bags already in the longer rate have). */
export const BAG_WEIGHT_KG = 5;

const gql = <T = any>(query: string, variables?: Record<string, unknown>) => shopifyGraphQL<T>(query, variables ?? {}, "store3");

export type BagProfileReport = {
  bags: number;
  /** Bags whose every variant weighs at least BAG_MIN_WEIGHT_KG. */
  ok: number;
  wrong: { title: string; productId: string; weights: string; variantIds: string[] }[];
  /** Variants whose weight was set to BAG_WEIGHT_KG. */
  fixed: number;
  /** Bags left for the next run because the time ran out. */
  remaining: number;
  notInShopify: number;
  error?: string;
};

type VariantNode = { id: string; inventoryItem: { measurement: { weight: { value: number; unit: string } | null } } | null };

const kg = (w: { value: number; unit: string } | null | undefined) => {
  if (!w) return 0;
  const f: Record<string, number> = { KILOGRAMS: 1, GRAMS: 0.001, POUNDS: 0.45359237, OUNCES: 0.028349523125 };
  return w.value * (f[w.unit] ?? 1);
};

/** Reads (and with apply: true, fixes) bags that weigh too little for the longer delivery rate. Never throws. */
export async function syncBagDeliveryProfile(opts: { apply: boolean; deadlineMs?: number }): Promise<BagProfileReport> {
  const report: BagProfileReport = { bags: 0, ok: 0, wrong: [], fixed: 0, remaining: 0, notInShopify: 0 };
  if (!store3Configured()) return { ...report, error: "store3 är inte konfigurerad" };
  const started = Date.now();
  try {
    const { data: coll, error: e1 } = await supabaseService.from("collections").select("id").eq("handle", BAG_COLLECTION_HANDLE).single();
    if (e1 || !coll) throw new Error(`Hittade inte kollektionen ${BAG_COLLECTION_HANDLE}`);
    const { data: links, error: e2 } = await supabaseService
      .from("collection_products")
      .select("products!inner(store3_shopify_product_id)")
      .eq("collection_id", coll.id)
      .limit(5000);
    if (e2) throw new Error(`Supabase: ${e2.message}`);
    const ids = new Set<string>();
    for (const l of (links ?? []) as Array<{ products: { store3_shopify_product_id: string | null } | { store3_shopify_product_id: string | null }[] }>) {
      const p = Array.isArray(l.products) ? l.products[0] : l.products;
      if (p?.store3_shopify_product_id) ids.add(p.store3_shopify_product_id);
    }
    const productIds = Array.from(ids).map((id) => (id.startsWith("gid://") ? id : `gid://shopify/Product/${id}`));
    report.bags = productIds.length;
    if (!productIds.length) return report;

    // Each bag's variants and their weight (25 products a call keeps the query cost low).
    for (let i = 0; i < productIds.length; i += 25) {
      const res = await gql<{ nodes: Array<{ id: string; title: string; variants: { nodes: VariantNode[]; pageInfo: { hasNextPage: boolean } } } | null> }>(
        `query($ids:[ID!]!){ nodes(ids:$ids){ ... on Product { id title variants(first:20){ nodes { id inventoryItem { measurement { weight { value unit } } } } pageInfo { hasNextPage } } } } }`,
        { ids: productIds.slice(i, i + 25) },
      );
      for (const n of res.nodes) {
        if (!n?.id) {
          report.notInShopify++;
          continue;
        }
        if (n.variants.pageInfo.hasNextPage) throw new Error(`${n.title} har fler än 20 varianter`);
        const light = n.variants.nodes.filter((v) => kg(v.inventoryItem?.measurement.weight) < BAG_MIN_WEIGHT_KG);
        if (!light.length) {
          report.ok++;
          continue;
        }
        const weights = Array.from(new Set(light.map((v) => { const w = v.inventoryItem?.measurement.weight; return w ? `${w.value} ${w.unit === "KILOGRAMS" ? "kg" : w.unit}` : "ingen vikt"; })));
        report.wrong.push({ title: n.title, productId: n.id, weights: weights.join(", "), variantIds: light.map((v) => v.id) });
      }
    }
    if (!opts.apply || !report.wrong.length) return report;

    // One call per product; what the deadline leaves is done on the next run.
    const deadline = started + (opts.deadlineMs ?? 60_000);
    for (const [idx, w] of report.wrong.entries()) {
      if (Date.now() > deadline) {
        report.remaining = report.wrong.length - idx;
        break;
      }
      const res = await gql(
        `mutation($productId:ID!,$variants:[ProductVariantsBulkInput!]!){ productVariantsBulkUpdate(productId:$productId, variants:$variants){ productVariants { id } userErrors { field message } } }`,
        {
          productId: w.productId,
          variants: w.variantIds.map((id) => ({ id, inventoryItem: { measurement: { weight: { value: BAG_WEIGHT_KG, unit: "KILOGRAMS" } } } })),
        },
      );
      if (res.productVariantsBulkUpdate.userErrors.length) throw new Error(`${w.title}: ${JSON.stringify(res.productVariantsBulkUpdate.userErrors)}`);
      report.fixed += w.variantIds.length;
    }
    return report;
  } catch (e) {
    return { ...report, error: (e as Error).message.slice(0, 500) };
  }
}
