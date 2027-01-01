// Fills the store3_shopify_* id columns (migration 0056) from the second-store -> store3 mapping
// written by verify-and-map.ts, so the site can switch with SHOPIFY_ACTIVE_STORE=store3.
//
// Writes ONLY store3_shopify_product_id / store3_shopify_variant_id. The shopify_* and new_shopify_*
// columns are never written. Discount ids are filled by the discount sync itself
// (sync-discounts.ts). Dry run by default; --write applies. Idempotent.
//
// Usage: npx tsx scripts/store3-shopify/fill-store3-ids.ts <mapping.json> [--write]
import { readFileSync } from "node:fs";
import { supabaseService as db } from "../../lib/supabase/service-client.ts";

const mapPath = process.argv[2];
if (!mapPath) throw new Error("usage: fill-store3-ids.ts <mapping.json> [--write]");
const write = process.argv.includes("--write");
const mapping = JSON.parse(readFileSync(mapPath, "utf8")) as { products: Record<string, string>; variants: Record<string, string> };

async function all(table: string, select: string) {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(select).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data!);
    if (data!.length < 1000) break;
  }
  return rows;
}

const products = await all("products", "id, handle, status, new_shopify_product_id, store3_shopify_product_id");
const variants = await all("product_variants", "id, new_shopify_variant_id, store3_shopify_variant_id");

const changes: { table: string; id: string; column: string; value: string }[] = [];
const unmapped: string[] = [];
for (const p of products) {
  const target = p.new_shopify_product_id ? mapping.products[p.new_shopify_product_id] : undefined;
  if (!target) { unmapped.push(`${p.handle} [${p.status}]`); continue; }
  if (p.store3_shopify_product_id !== target) changes.push({ table: "products", id: p.id, column: "store3_shopify_product_id", value: target });
}
let unmappedVariants = 0;
for (const v of variants) {
  const target = v.new_shopify_variant_id ? mapping.variants[v.new_shopify_variant_id] : undefined;
  if (!target) { unmappedVariants++; continue; }
  if (v.store3_shopify_variant_id !== target) changes.push({ table: "product_variants", id: v.id, column: "store3_shopify_variant_id", value: target });
}

const count = (t: string) => changes.filter((c) => c.table === t).length;
console.log(`${products.length} products, ${variants.length} variants in Supabase.`);
console.log(`To set: ${count("products")} products, ${count("product_variants")} variants.`);
console.log(`Without a store3 id: ${unmapped.length} products (${unmapped.join(", ") || "none"}), ${unmappedVariants} variants.`);

if (!write) {
  console.log("Dry run. Nothing written. Pass --write to apply.");
} else {
  let done = 0;
  for (const c of changes) {
    const { error } = await db.from(c.table).update({ [c.column]: c.value }).eq("id", c.id);
    if (error) throw new Error(`${c.table} ${c.id}: ${error.message}`);
    if (++done % 200 === 0) console.log(`  ...${done}/${changes.length}`);
  }
  console.log(`Written: ${done}.`);
}
