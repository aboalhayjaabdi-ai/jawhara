import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";
import { store3Configured } from "@/lib/shopify/store3-price-sync";

// Bags in the checkout store (store3) belong in the delivery profile with the longer delivery time
// (a custom profile made in Shopify admin), not in Shopify's default profile. Products created by
// the "Synka nya produkter till Shopify" button (store3-product-sync.ts) land in the default
// profile, so this moves every bag's variants into the bag profile.
//
// Bags = the site's collection "Väskor" (handle vaskor-och-tillbehor), the same collection the
// site's own delivery times use (delivery_time_rules). The bag profile is not stored anywhere: it is
// the custom (non-default) profile that most bags are already in, so renaming it in Shopify is fine.
// Nothing else is changed: no other products, rates or zones.

if (typeof window !== "undefined") {
  throw new Error("lib/shopify/store3-bag-profile.ts must never be imported into client code");
}

const BAG_COLLECTION_HANDLE = "vaskor-och-tillbehor";

const gql = <T = any>(query: string, variables?: Record<string, unknown>) => shopifyGraphQL<T>(query, variables ?? {}, "store3");

export type BagProfileReport = {
  bags: number;
  profile: { id: string; name: string } | null;
  inProfile: number;
  wrong: { title: string; profile: string; variantIds: string[] }[];
  moved: number;
  notInShopify: number;
  error?: string;
};

type VariantNode = { id: string; deliveryProfile: { id: string; name: string; default: boolean } | null };

/** Reads (and with apply: true, moves) bags that are not in the bag delivery profile. Never throws. */
export async function syncBagDeliveryProfile(opts: { apply: boolean }): Promise<BagProfileReport> {
  const report: BagProfileReport = { bags: 0, profile: null, inProfile: 0, wrong: [], moved: 0, notInShopify: 0 };
  if (!store3Configured()) return { ...report, error: "store3 är inte konfigurerad" };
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
    const productIds = Array.from(ids);
    report.bags = productIds.length;
    if (!productIds.length) return report;

    // Each bag's variants and the profile each variant is in (25 products a call keeps the query cost low).
    const products: { id: string; title: string; variants: VariantNode[] }[] = [];
    for (let i = 0; i < productIds.length; i += 25) {
      const res = await gql<{ nodes: Array<{ id: string; title: string; variants: { nodes: VariantNode[]; pageInfo: { hasNextPage: boolean } } } | null> }>(
        `query($ids:[ID!]!){ nodes(ids:$ids){ ... on Product { id title variants(first:20){ nodes { id deliveryProfile { id name default } } pageInfo { hasNextPage } } } } }`,
        { ids: productIds.slice(i, i + 25) },
      );
      for (const n of res.nodes) {
        if (!n?.id) {
          report.notInShopify++;
          continue;
        }
        if (n.variants.pageInfo.hasNextPage) throw new Error(`${n.title} har fler än 20 varianter`);
        products.push({ id: n.id, title: n.title, variants: n.variants.nodes });
      }
    }

    // The bag profile: the custom profile most bag variants are in.
    const counts = new Map<string, { id: string; name: string; n: number }>();
    for (const p of products) {
      for (const v of p.variants) {
        const d = v.deliveryProfile;
        if (!d || d.default) continue;
        const c = counts.get(d.id) ?? { id: d.id, name: d.name, n: 0 };
        c.n++;
        counts.set(d.id, c);
      }
    }
    const best = Array.from(counts.values()).sort((a, b) => b.n - a.n)[0];
    if (!best) throw new Error("Ingen väska ligger i en egen leveransprofil i Shopify, så det finns ingen väskprofil att flytta till.");
    report.profile = { id: best.id, name: best.name };

    for (const p of products) {
      const off = p.variants.filter((v) => v.deliveryProfile?.id !== best.id);
      if (!off.length) {
        report.inProfile++;
        continue;
      }
      const names = Array.from(new Set(off.map((v) => v.deliveryProfile?.name ?? "ingen profil")));
      report.wrong.push({ title: p.title, profile: names.join(", "), variantIds: off.map((v) => v.id) });
    }
    if (!opts.apply || !report.wrong.length) return report;

    // A variant is in exactly one profile: associating it with the bag profile takes it out of the other.
    const variantIds = report.wrong.flatMap((w) => w.variantIds);
    for (let i = 0; i < variantIds.length; i += 100) {
      const chunk = variantIds.slice(i, i + 100);
      const res = await gql(
        `mutation($id:ID!,$profile:DeliveryProfileInput!){ deliveryProfileUpdate(id:$id, profile:$profile){ profile { id } userErrors { field message } } }`,
        { id: best.id, profile: { variantsToAssociate: chunk } },
      );
      if (res.deliveryProfileUpdate.userErrors.length) throw new Error(`deliveryProfileUpdate: ${JSON.stringify(res.deliveryProfileUpdate.userErrors)}`);
      report.moved += chunk.length;
    }
    return report;
  } catch (e) {
    return { ...report, error: (e as Error).message.slice(0, 500) };
  }
}
