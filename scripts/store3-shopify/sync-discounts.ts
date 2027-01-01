// Pushes the site's discounts (Supabase `discounts`) into the THIRD store with the site's own
// discount sync (lib/shopify/discount-sync.ts), exactly as the admin does on every discount save.
// Run with SHOPIFY_ACTIVE_STORE=store3 so the sync targets store3 and writes store3_shopify_discount_id.
//
// Covers every live discount (active/scheduled) plus any already linked to store3 (so an expired
// one gets switched off there). The bag gift offer ("Valfritt Smycke") stays off in Shopify when a
// gift line product is configured for store3 (lib/shopify/gift-line.ts).
//
// Usage: SHOPIFY_ACTIVE_STORE=store3 npx tsx scripts/store3-shopify/sync-discounts.ts
if (process.env.SHOPIFY_ACTIVE_STORE !== "store3") throw new Error("Run with SHOPIFY_ACTIVE_STORE=store3.");
const { supabaseService: db } = await import("../../lib/supabase/service-client.ts");
const { syncDiscountToShopify } = await import("../../lib/shopify/discount-sync.ts");

const { data, error } = await db.from("discounts").select("id, title, status, store3_shopify_discount_id");
if (error) throw new Error(error.message);
const todo = (data ?? []).filter((d: any) => d.status === "active" || d.status === "scheduled" || d.store3_shopify_discount_id);
let failed = 0;
for (const d of todo) {
  const r = await syncDiscountToShopify(d.id);
  if (!r.ok) failed++;
  console.log(`${d.title} [${d.status}]: ${r.ok ? `${r.action} ${r.shopifyDiscountId ?? ""} ${r.warnings.join(" ")}` : `FAILED ${r.error}`}`);
}
if (failed) process.exitCode = 1;
