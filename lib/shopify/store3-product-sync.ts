import { createHash } from "crypto";
import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";

// Creates the site's active products that are missing in the checkout store (store3), the same
// minimal way scripts/store3-shopify/import-catalog.ts did for the first catalog: title, status,
// one "Default Title" variant (price, compare-at price, SKU, taxable, inventory settings, weight 0),
// published to the same sales channels as the products already there. No description, vendor,
// tags, SEO, collections or images. Then writes store3_shopify_product_id / _variant_id back to
// Supabase so the cart can sell it.
//
// Handles look random (like the rest of store3, see docs/store3-shopify-switch.md) but are derived
// from the site's product uuid, so productSet can upsert by handle: a rerun after a partial failure
// updates the same Shopify product instead of creating a duplicate.

const gql = <T = any>(query: string, variables?: Record<string, unknown>) => shopifyGraphQL<T>(query, variables ?? {}, "store3");

export function store3HandleFor(productId: string): string {
  const n = BigInt("0x" + createHash("sha256").update(`store3-handle:${productId}`).digest("hex").slice(0, 16));
  return n.toString(36).padStart(8, "0").slice(-8);
}

type Row = {
  id: string;
  handle: string;
  title: string;
  product_variants: {
    id: string;
    title: string | null;
    price: number | string | null;
    compare_at_price: number | string | null;
    sku: string | null;
    taxable: boolean | null;
    inventory_policy: string | null;
    inventory_tracked: boolean | null;
    inventory_quantity: number | null;
  }[];
};

export type SyncReport = {
  missing: number;
  candidates: { handle: string; title: string; price: string | null }[];
  skipped: { handle: string; reason: string }[];
  created: { handle: string; title: string; shopifyHandle: string; productId: string }[];
  failed: { handle: string; error: string }[];
  remaining: number;
};

const money = (v: number | string | null) => (v === null || v === undefined || v === "" ? null : Number(v).toFixed(2));

export async function syncMissingProductsToStore3(opts: { apply: boolean; limit: number; deadlineMs: number }): Promise<SyncReport> {
  const started = Date.now();
  const { data, error } = await supabaseService
    .from("products")
    .select("id, handle, title, product_variants(id, title, price, compare_at_price, sku, taxable, inventory_policy, inventory_tracked, inventory_quantity)")
    .eq("status", "active")
    .is("store3_shopify_product_id", null)
    .order("created_at");
  if (error) throw new Error(`Supabase: ${error.message}`);
  const rows = (data ?? []) as Row[];

  const report: SyncReport = { missing: rows.length, candidates: [], skipped: [], created: [], failed: [], remaining: 0 };
  const ok: Row[] = [];
  for (const r of rows) {
    const v = r.product_variants;
    if (v.length !== 1 || (v[0].title && v[0].title !== "Default Title")) {
      report.skipped.push({ handle: r.handle, reason: `${v.length} varianter: bara produkter utan varianter synkas automatiskt` });
    } else if (money(v[0].price) === null) {
      report.skipped.push({ handle: r.handle, reason: "saknar pris" });
    } else {
      ok.push(r);
      report.candidates.push({ handle: r.handle, title: r.title, price: money(v[0].price) });
    }
  }
  if (!opts.apply) {
    report.remaining = ok.length;
    return report;
  }

  // Sales channels: the same as an active product already linked to store3 (Headless).
  const { data: ref } = await supabaseService
    .from("products")
    .select("store3_shopify_product_id")
    .eq("status", "active")
    .not("store3_shopify_product_id", "is", null)
    .limit(1)
    .single();
  if (!ref?.store3_shopify_product_id) throw new Error("Hittade ingen befintlig store3-produkt att kopiera säljkanaler från.");
  const refPubs = await gql(
    `query($id:ID!){ product(id:$id){ resourcePublicationsV2(first:50){ nodes { isPublished publication { id name } } } } }`,
    { id: ref.store3_shopify_product_id }
  );
  const pubIds: string[] = (refPubs.product?.resourcePublicationsV2?.nodes ?? []).filter((n: any) => n.isPublished).map((n: any) => n.publication.id);
  if (!pubIds.length) throw new Error("Referensprodukten i store3 är inte publicerad i någon säljkanal.");

  const meta = await gql(`{ locations(first:10){ nodes { id isActive fulfillsOnlineOrders } } }`);
  const location = meta.locations.nodes.find((l: any) => l.isActive && l.fulfillsOnlineOrders) ?? meta.locations.nodes[0];
  if (!location) throw new Error("store3 har ingen lagerplats.");

  const todo = ok.slice(0, opts.limit);
  for (const r of todo) {
    if (Date.now() - started > opts.deadlineMs) break;
    const v = r.product_variants[0];
    const shopifyHandle = store3HandleFor(r.id);
    try {
      // Never upsert onto a product that already belongs to another site product.
      const existing = await gql(`query($h:String!){ productByIdentifier(identifier:{handle:$h}){ id } }`, { h: shopifyHandle });
      const existingId: string | undefined = existing.productByIdentifier?.id;
      if (existingId) {
        const { data: owner } = await supabaseService.from("products").select("id").eq("store3_shopify_product_id", existingId).maybeSingle();
        if (owner && owner.id !== r.id) throw new Error(`handle ${shopifyHandle} används redan av en annan produkt`);
      }

      const input = {
        handle: shopifyHandle,
        title: r.title,
        status: "ACTIVE",
        productOptions: [{ name: "Title", position: 1, values: [{ name: "Default Title" }] }],
        variants: [
          {
            position: 1,
            optionValues: [{ optionName: "Title", name: "Default Title" }],
            price: money(v.price),
            compareAtPrice: money(v.compare_at_price),
            sku: v.sku ?? null,
            taxable: v.taxable ?? false,
            inventoryPolicy: v.inventory_policy === "CONTINUE" ? "CONTINUE" : "DENY",
            inventoryItem: {
              tracked: v.inventory_tracked ?? false,
              requiresShipping: true,
              measurement: { weight: { value: 0, unit: "KILOGRAMS" } },
            },
            inventoryQuantities: [{ locationId: location.id, name: "available", quantity: v.inventory_quantity ?? 0 }],
          },
        ],
      };
      const res = await gql(
        `mutation($input:ProductSetInput!,$identifier:ProductSetIdentifiers!){
          productSet(input:$input, identifier:$identifier, synchronous:true){
            product { id variants(first:5){ nodes { id } } }
            userErrors { field message code }
          }
        }`,
        { input, identifier: { handle: shopifyHandle } }
      );
      if (res.productSet.userErrors.length) throw new Error(JSON.stringify(res.productSet.userErrors));
      const productGid: string = res.productSet.product.id;
      const variantGid: string | undefined = res.productSet.product.variants.nodes[0]?.id;
      if (!variantGid) throw new Error("Shopify gav ingen variant tillbaka");

      const pub = await gql(
        `mutation($id:ID!,$input:[PublicationInput!]!){ publishablePublish(id:$id,input:$input){ userErrors { field message } } }`,
        { id: productGid, input: pubIds.map((publicationId) => ({ publicationId })) }
      );
      if (pub.publishablePublish.userErrors.length) throw new Error(`publicering: ${JSON.stringify(pub.publishablePublish.userErrors)}`);

      const e1 = (await supabaseService.from("product_variants").update({ store3_shopify_variant_id: variantGid }).eq("id", v.id)).error;
      if (e1) throw new Error(`Supabase variant: ${e1.message}`);
      const e2 = (await supabaseService.from("products").update({ store3_shopify_product_id: productGid }).eq("id", r.id)).error;
      if (e2) throw new Error(`Supabase produkt: ${e2.message}`);

      report.created.push({ handle: r.handle, title: r.title, shopifyHandle, productId: productGid });
    } catch (e) {
      report.failed.push({ handle: r.handle, error: (e as Error).message.slice(0, 500) });
    }
  }
  report.remaining = ok.length - report.created.length;
  return report;
}
