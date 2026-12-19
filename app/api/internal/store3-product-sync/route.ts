import { timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { activeStore, isStoreConfigured } from "@/lib/shopify/stores";
import { syncMissingProductsToStore3 } from "@/lib/shopify/store3-product-sync";

// TEMPORARY: one-off sync of the new bags into store3 (lib/shopify/store3-product-sync.ts).
// Authorized by STORE3_PRODUCT_SYNC_SECRET, set by the owner on Vercel. Remove this route and that
// env var once the sync has run.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  const secret = process.env.STORE3_PRODUCT_SYNC_SECRET ?? "";
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (secret.length < 16 || !token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!isStoreConfigured("store3")) return NextResponse.json({ error: "store3 not configured", activeStore: activeStore() }, { status: 500 });
  const apply = req.nextUrl.searchParams.get("apply") === "1";
  const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") ?? "40") || 40, 1), 200);
  try {
    const report = await syncMissingProductsToStore3({ apply, limit, deadlineMs: 240_000 });
    if (apply && (report.created.length || report.failed.length)) {
      await supabaseService.from("audit_log").insert({
        actor_id: null,
        action: "shopify.store3_product_sync",
        entity_type: "product",
        detail: {
          created: report.created.map((c) => ({ handle: c.handle, shopify_handle: c.shopifyHandle, shopify_product_id: c.productId })),
          failed: report.failed,
        },
      });
    }
    return NextResponse.json({ activeStore: activeStore(), apply, ...report });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, activeStore: activeStore() }, { status: 500 });
  }
}
