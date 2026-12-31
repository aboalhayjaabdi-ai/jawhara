"use server";

import { redirect } from "next/navigation";
import { requireAdmin, requireFullAdmin, logAdminAction } from "@/lib/admin/auth";
import { syncMissingProductsToStore3 } from "@/lib/shopify/store3-product-sync";
import { syncBagDeliveryProfile } from "@/lib/shopify/store3-bag-profile";

// Server actions for page.tsx: sync new site products into store3.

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
    // New bags land in Shopify's default delivery profile: move them to the bag profile right away.
    const bags = r.created.length ? await syncBagDeliveryProfile({ apply: true }) : null;
    await logAdminAction(admin.adminId, "shopify.store3_product_sync", "product", undefined, {
      created: r.created.map((c) => ({ handle: c.handle, shopify_handle: c.shopifyHandle, shopify_product_id: c.productId })),
      failed: r.failed,
      ...(bags ? { bag_profile: { profile: bags.profile?.name ?? null, moved: bags.moved, error: bags.error ?? null } } : {}),
    });
    result = `klart-${r.created.length}-${r.failed.length}-${r.remaining}`;
  } catch (e) {
    console.error("store3 product sync failed:", e);
    result = "fel";
  }
  redirect(`/admin/settings/shopify-synk?resultat=${result}`);
}

export async function previewBagDeliveryProfile() {
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) throw new Error("Inte tillåtet för den här rollen.");
  return syncBagDeliveryProfile({ apply: false });
}

export async function applyBagDeliveryProfile() {
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) throw new Error("Inte tillåtet för den här rollen.");
  const r = await syncBagDeliveryProfile({ apply: true });
  await logAdminAction(admin.adminId, "shopify.store3_bag_profile", "product", undefined, {
    profile: r.profile?.name ?? null,
    moved: r.moved,
    products: r.wrong.map((w) => w.title),
    error: r.error ?? null,
  });
  redirect(`/admin/settings/shopify-synk?vaskor=${r.error ? "fel" : `klart-${r.moved}`}`);
}
