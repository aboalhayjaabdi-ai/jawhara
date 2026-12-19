import { createHash, timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { activeStore, isStoreConfigured } from "@/lib/shopify/stores";
import { syncMissingProductsToStore3 } from "@/lib/shopify/store3-product-sync";

// TEMPORARY: one-off sync of the new bags into store3 (lib/shopify/store3-product-sync.ts).
// Authorized by a one-time token whose SHA-256 and expiry sit in store_settings
// (key tmp_store3_product_sync). Remove this route and that row once the sync has run.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function authorized(req: NextRequest): Promise<boolean> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (token.length < 32) return false;
  const { data } = await supabaseService.from("store_settings").select("value").eq("key", "tmp_store3_product_sync").maybeSingle();
  const v = data?.value as { sha256?: string; expires_at?: string } | undefined;
  if (!v?.sha256 || !v.expires_at || Date.parse(v.expires_at) < Date.now()) return false;
  const a = Buffer.from(createHash("sha256").update(token).digest("hex"));
  const b = Buffer.from(v.sha256);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!(await authorized(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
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
