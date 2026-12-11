import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";

// TEMPORARY tool for the Shopify product handle migration (store3 handles -> random codes).
// Remove this route and the HANDLE_MIGRATION_SECRET env var once the migration is done.
//
// SHOPIFY ONLY. It changes the `handle` field of products in the checkout store (store3) and
// nothing else: it never writes to the site's database, so site URLs, the Meta/Google feed, pixel
// and CAPI ids stay exactly as they are. The Shopify mutation sends only { id, handle }, so the
// product id, its variants and every id the site uses for cart/checkout/order sync are untouched.
//
// GET  ?mode=products                 -> every store3 product: id, handle, status, variants (id, price, sku)
// GET  ?mode=channels                 -> store3 sales channels (publications)
// POST { items: [{ productId | gid, newHandle }], dryRun? }   (productId = site products.id, or gid =
//      a store3 product gid for the few store3 products the site has no row for; max 25)
// Auth: Authorization: Bearer <HANDLE_MIGRATION_SECRET>

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STORE = "store3" as const;
const MAX_ITEMS = 25;

function authorized(req: NextRequest): boolean {
  const secret = process.env.HANDLE_MIGRATION_SECRET;
  if (!secret || secret.length < 32) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

type ShopifyProduct = {
  id: string;
  handle: string;
  title: string;
  status: string;
  variants: { nodes: { id: string; price: string; sku: string | null }[] };
};

async function shopifyProduct(gid: string): Promise<ShopifyProduct | null> {
  const data = await shopifyGraphQL<{ product: ShopifyProduct | null }>(
    `query($id: ID!) { product(id: $id) { id handle title status variants(first: 100) { nodes { id price sku } } } }`,
    { id: gid },
    STORE
  );
  return data.product;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const mode = req.nextUrl.searchParams.get("mode");

  if (mode === "channels") {
    const data = await shopifyGraphQL<{ publications: { nodes: { id: string; name: string }[] } }>(
      `{ publications(first: 50) { nodes { id name } } }`,
      {},
      STORE
    );
    return NextResponse.json({ publications: data.publications.nodes });
  }

  if (mode === "products") {
    const all: ShopifyProduct[] = [];
    let after: string | null = null;
    for (;;) {
      const data: { products: { nodes: ShopifyProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await shopifyGraphQL(
        `query($a: String) { products(first: 100, after: $a) { nodes { id handle title status variants(first: 100) { nodes { id price sku } } } pageInfo { hasNextPage endCursor } } }`,
        { a: after },
        STORE
      );
      all.push(...data.products.nodes);
      if (!data.products.pageInfo.hasNextPage) break;
      after = data.products.pageInfo.endCursor;
    }
    return NextResponse.json({ count: all.length, products: all });
  }

  return NextResponse.json({ error: "mode must be products or channels" }, { status: 400 });
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const dryRun = body?.dryRun === true;
  const items: { productId?: string; gid?: string; newHandle: string }[] = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0 || items.length > MAX_ITEMS) return NextResponse.json({ error: `1-${MAX_ITEMS} items` }, { status: 400 });

  const ids = items.flatMap((i) => (typeof i.productId === "string" ? [i.productId] : []));
  const { data: rows, error } = ids.length
    ? await supabaseService.from("products").select("id, handle, store3_shopify_product_id").in("id", ids)
    : { data: [], error: null };
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const byId = new Map((rows ?? []).map((r: any) => [r.id as string, r]));

  const results: Record<string, unknown>[] = [];
  for (const item of items) {
    const newHandle = typeof item.newHandle === "string" ? item.newHandle : "";
    const row = item.productId ? byId.get(item.productId) : undefined;
    const directGid = !item.productId && typeof item.gid === "string" && /^gid:\/\/shopify\/Product\/\d+$/.test(item.gid) ? item.gid : null;
    const gid: string | null = row?.store3_shopify_product_id ?? directGid;
    if (!gid) { results.push({ productId: item.productId ?? null, gid: item.gid ?? null, ok: false, error: "no site product / no store3 id" }); continue; }
    if (!HANDLE_RE.test(newHandle) || newHandle.length < 4 || newHandle.length > 64) { results.push({ productId: item.productId, ok: false, error: "invalid handle" }); continue; }

    try {
      const before = await shopifyProduct(gid);
      if (!before) { results.push({ productId: item.productId, ok: false, error: "not found in store3" }); continue; }
      if (before.handle === newHandle) { results.push({ productId: item.productId, gid, ok: true, unchanged: true, handle: newHandle }); continue; }
      if (dryRun) { results.push({ productId: item.productId, gid, ok: true, dryRun: true, from: before.handle, to: newHandle }); continue; }

      const res = await shopifyGraphQL<{
        productUpdate: { product: { id: string; handle: string } | null; userErrors: { field: string[] | null; message: string }[] };
      }>(
        `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id handle } userErrors { field message } } }`,
        { product: { id: gid, handle: newHandle } },
        STORE
      );
      const errs = res.productUpdate.userErrors;
      if (errs.length) { results.push({ productId: item.productId, gid, ok: false, error: errs.map((e) => e.message).join("; "), from: before.handle }); continue; }

      // Read back and compare: same product id, same variants (ids, prices, SKUs), same status; only the handle differs.
      const after = await shopifyProduct(gid);
      const sameVariants = !!after && JSON.stringify(after.variants.nodes) === JSON.stringify(before.variants.nodes);
      const intact = !!after && after.id === before.id && after.status === before.status && after.title === before.title && sameVariants;
      if (!after || after.handle !== newHandle || !intact) {
        // Anything unexpected: put the old handle back.
        await shopifyGraphQL(`mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { userErrors { message } } }`, { product: { id: gid, handle: before.handle } }, STORE).catch(() => {});
        results.push({ productId: item.productId, gid, ok: false, error: "read-back mismatch; reverted", from: before.handle, got: after?.handle });
        continue;
      }
      results.push({ productId: item.productId, gid, ok: true, from: before.handle, to: after.handle, variants: after.variants.nodes.length });
    } catch (e: any) {
      results.push({ productId: item.productId, gid, ok: false, error: String(e?.message ?? e).slice(0, 300) });
    }
  }

  if (!dryRun) {
    await supabaseService
      .from("audit_log")
      .insert({ actor_id: null, action: "shopify.store3_handles", entity_type: "product", entity_id: null, detail: { via: "handle-migration", results } })
      .then(() => {}, () => {});
  }
  return NextResponse.json({ dryRun, results });
}
