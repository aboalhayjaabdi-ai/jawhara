import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";
import { storeConfig } from "@/lib/shopify/stores";

// TEMPORARY tool for the product handle migration (old readable handles -> random codes).
// Remove this route and the HANDLE_MIGRATION_SECRET env var once the migration is done.
//
// Changes ONLY the handle: on the site (products.handle) and on the same product in the checkout
// store (store3, Shopify productUpdate with id + handle only). Product/variant ids and every
// Shopify id column on the site stay exactly as they are, so cart, checkout, order sync, discounts,
// the Meta/Google feed (g:id = products.id) and pixel/CAPI content ids (products.id) are untouched.
// The old URL gets a 308 redirect to the new one (middleware keeps ?fbclid=/utm_* on redirects).
//
// GET  ?productId=<uuid>                      -> site handle + store3 handle (read only)
// POST { productId, newHandle, dryRun? }      -> rename; calling it again with the old handle reverts it
// Auth: Authorization: Bearer <HANDLE_MIGRATION_SECRET>

export const dynamic = "force-dynamic";

const HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STORE = "store3" as const;

function authorized(req: NextRequest): boolean {
  const secret = process.env.HANDLE_MIGRATION_SECRET;
  if (!secret || secret.length < 32) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function shopifyHandle(gid: string): Promise<string | null> {
  const data = await shopifyGraphQL<{ product: { id: string; handle: string } | null }>(
    `query($id: ID!) { product(id: $id) { id handle } }`,
    { id: gid },
    STORE
  );
  return data.product?.handle ?? null;
}

async function setShopifyHandle(gid: string, handle: string): Promise<string> {
  const data = await shopifyGraphQL<{
    productUpdate: { product: { id: string; handle: string } | null; userErrors: { field: string[] | null; message: string }[] };
  }>(
    `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id handle } userErrors { field message } } }`,
    { product: { id: gid, handle } },
    STORE
  );
  const errors = data.productUpdate.userErrors;
  if (errors.length) throw new Error(`Shopify: ${errors.map((e) => e.message).join("; ")}`);
  const got = data.productUpdate.product?.handle;
  if (!got) throw new Error("Shopify returned no product.");
  return got;
}

async function loadProduct(productId: string) {
  const { data, error } = await supabaseService
    .from("products")
    .select("id, handle, title, status, store3_shopify_product_id")
    .eq("id", productId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { id: string; handle: string; title: string; status: string; store3_shopify_product_id: string | null } | null;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const productId = req.nextUrl.searchParams.get("productId") ?? "";
  const product = await loadProduct(productId);
  if (!product) return NextResponse.json({ error: "product not found" }, { status: 404 });
  const s3 = product.store3_shopify_product_id && storeConfig(STORE).domain ? await shopifyHandle(product.store3_shopify_product_id) : null;
  const { data: redirects } = await supabaseService
    .from("url_redirects")
    .select("source_path, destination_path")
    .or(`source_path.eq./products/${product.handle},destination_path.eq./products/${product.handle}`);
  return NextResponse.json({ product, store3Handle: s3, redirects: redirects ?? [] });
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const productId = typeof body?.productId === "string" ? body.productId : "";
  const newHandle = typeof body?.newHandle === "string" ? body.newHandle.trim().toLowerCase() : "";
  const dryRun = body?.dryRun === true;
  if (!HANDLE_RE.test(newHandle) || newHandle.length < 4 || newHandle.length > 64) {
    return NextResponse.json({ error: "invalid handle" }, { status: 400 });
  }

  const product = await loadProduct(productId);
  if (!product) return NextResponse.json({ error: "product not found" }, { status: 404 });
  const oldHandle = product.handle;
  if (oldHandle === newHandle) return NextResponse.json({ ok: true, unchanged: true, handle: oldHandle });

  const { data: taken } = await supabaseService.from("products").select("id").eq("handle", newHandle).maybeSingle();
  if (taken) return NextResponse.json({ error: "handle already used by another product" }, { status: 409 });

  const gid = product.store3_shopify_product_id;
  if (!gid) return NextResponse.json({ error: "product has no store3 Shopify id" }, { status: 409 });
  const before = await shopifyHandle(gid);
  if (!before) return NextResponse.json({ error: "product not found in store3" }, { status: 409 });

  if (dryRun) return NextResponse.json({ ok: true, dryRun: true, productId, title: product.title, oldHandle, newHandle, store3HandleBefore: before });

  // 1. Shopify first: if it refuses (or gives back a different handle), nothing on the site changes.
  const got = await setShopifyHandle(gid, newHandle);
  if (got !== newHandle) {
    await setShopifyHandle(gid, before).catch(() => {});
    return NextResponse.json({ error: `Shopify gave handle "${got}" instead of "${newHandle}"; reverted` }, { status: 409 });
  }

  // 2. The site's own handle (only if it is still the one read above).
  const { data: updated, error: updateError } = await supabaseService
    .from("products")
    .update({ handle: newHandle, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("handle", oldHandle)
    .select("id");
  if (updateError || !updated?.length) {
    await setShopifyHandle(gid, before).catch(() => {});
    return NextResponse.json({ error: `site update failed: ${updateError?.message ?? "handle changed meanwhile"}; Shopify reverted` }, { status: 500 });
  }

  // 3. Redirects: old URL -> new URL. A redirect FROM the new URL would hide the new page, so it
  // goes; earlier redirects that pointed at the old URL now point straight at the new one.
  const oldPath = `/products/${oldHandle}`;
  const newPath = `/products/${newHandle}`;
  const redirectErrors: string[] = [];
  const r1 = await supabaseService.from("url_redirects").delete().eq("source_path", newPath);
  if (r1.error) redirectErrors.push(r1.error.message);
  const r2 = await supabaseService.from("url_redirects").update({ destination_path: newPath }).eq("destination_path", oldPath);
  if (r2.error) redirectErrors.push(r2.error.message);
  const r3 = await supabaseService.from("url_redirects").delete().eq("source_path", oldPath);
  if (r3.error) redirectErrors.push(r3.error.message);
  const r4 = await supabaseService.from("url_redirects").insert({ source_path: oldPath, destination_path: newPath });
  if (r4.error) redirectErrors.push(r4.error.message);

  // 4. Internal visit statistics (admin "Mest visade produkter") follow the product.
  const r5 = await supabaseService.from("analytics_events").update({ product_handle: newHandle }).eq("product_handle", oldHandle);

  await supabaseService
    .from("audit_log")
    .insert({ actor_id: null, action: "products.update_handle", entity_type: "product", entity_id: productId, detail: { oldHandle, newHandle, via: "handle-migration" } })
    .then(() => {}, () => {});

  revalidatePath(oldPath);
  revalidatePath(newPath);
  revalidatePath("/");
  revalidatePath("/collections/[handle]", "page");
  revalidatePath("/sitemap.xml");

  return NextResponse.json({
    ok: true,
    productId,
    title: product.title,
    oldHandle,
    newHandle,
    store3HandleBefore: before,
    store3HandleAfter: got,
    redirectErrors,
    analyticsError: r5.error?.message ?? null,
  });
}
