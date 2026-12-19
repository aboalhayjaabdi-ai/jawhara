"use server";

import { redirect } from "next/navigation";
import { requireAdmin, requireFullAdmin, logAdminAction } from "@/lib/admin/auth";
import { syncMissingProductsToStore3 } from "@/lib/shopify/store3-product-sync";

// TEMPORARY (with page.tsx): one-off sync of the new bags into store3. Remove once it has run.

export async function previewStore3ProductSync() {
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) throw new Error("Inte tillåtet för den här rollen.");
  return syncMissingProductsToStore3({ apply: false, limit: 0, deadlineMs: 0 });
}

export async function applyStore3ProductSync() {
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) throw new Error("Inte tillåtet för den här rollen.");
  let result: string;
  try {
    const r = await syncMissingProductsToStore3({ apply: true, limit: 500, deadlineMs: 270_000 });
    await logAdminAction(admin.adminId, "shopify.store3_product_sync", "product", undefined, {
      created: r.created.map((c) => ({ handle: c.handle, shopify_handle: c.shopifyHandle, shopify_product_id: c.productId })),
      failed: r.failed,
    });
    result = `klart-${r.created.length}-${r.failed.length}-${r.remaining}`;
  } catch (e) {
    console.error("store3 product sync failed:", e);
    result = "fel";
  }
  redirect(`/admin/settings/shopify-synk?resultat=${result}`);
}
