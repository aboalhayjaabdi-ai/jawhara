"use server";

import { revalidatePath } from "next/cache";
import { requireFullAdminSession, logAdminAction } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { syncDiscountToShopify, describeDiscountSyncResult, deactivateShopifyDiscount } from "@/lib/shopify/discount-sync";
import { activeStore, ID_COLUMNS } from "@/lib/shopify/stores";

export type ActionResult = { ok: true; shopifyWarning?: string } | { ok: false; error: string };

export type DiscountFormInput = {
  title: string;
  kind: "automatic" | "code";
  code: string | null;
  status: "draft" | "scheduled" | "active" | "expired";
  shape: "order_percentage" | "bxgy";
  getPercentage: number | null;
  buyQuantity: number | null;
  buyItemType: "all" | "product" | "collection" | null;
  buyItemIds: string[] | null;
  getQuantity: number | null;
  getItemType: "all" | "product" | "collection" | null;
  getItemIds: string[] | null;
  combinesWithOrder: boolean;
  combinesWithProduct: boolean;
  combinesWithShipping: boolean;
  usesPerOrderLimit: number | null;
  usageLimit: number | null;
  appliesOncePerCustomer: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

export async function updateDiscount(discountId: string, input: DiscountFormInput): Promise<ActionResult> {
  const admin = await requireFullAdminSession();

  const title = input.title.trim();
  if (!title) return { ok: false, error: "Titel krävs." };
  if (input.kind === "code" && !input.code?.trim()) return { ok: false, error: "Kod krävs för kodbaserade rabatter." };
  if (input.shape === "bxgy" && (input.buyQuantity == null || input.getQuantity == null || !input.buyItemType || !input.getItemType)) {
    return { ok: false, error: "Köp X få Y kräver antal och regler för både köp- och få-sidan." };
  }
  if (input.getPercentage != null && (input.getPercentage < 1 || input.getPercentage > 100)) {
    return { ok: false, error: "Procent måste vara mellan 1 och 100." };
  }

  const isBxgy = input.shape === "bxgy";
  const { error } = await supabaseService
    .from("discounts")
    .update({
      title,
      kind: input.kind,
      code: input.kind === "code" ? input.code!.trim().toUpperCase() : null,
      status: input.status,
      get_percentage: input.getPercentage,
      buy_quantity: isBxgy ? input.buyQuantity : null,
      buy_item_type: isBxgy ? input.buyItemType : null,
      buy_item_ids: isBxgy && input.buyItemType !== "all" ? input.buyItemIds : null,
      get_quantity: isBxgy ? input.getQuantity : null,
      get_item_type: isBxgy ? input.getItemType : null,
      get_item_ids: isBxgy && input.getItemType !== "all" ? input.getItemIds : null,
      combines_with_order: input.combinesWithOrder,
      combines_with_product: input.combinesWithProduct,
      combines_with_shipping: input.combinesWithShipping,
      uses_per_order_limit: isBxgy ? input.usesPerOrderLimit : null,
      usage_limit: input.usageLimit,
      applies_once_per_customer: input.appliesOncePerCustomer,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
    })
    .eq("id", discountId);
  if (error) return { ok: false, error: error.message };

  await logAdminAction(admin.adminId, "discounts.update", "discount", discountId, { title, kind: input.kind, shape: input.shape, status: input.status });

  // Best-effort: pushes this exact change to Shopify now, rather than waiting for the next list-
  // page load's scheduler sweep (lib/admin/discount-scheduler.ts) to notice the status changed.
  // Never fails the save above -- Jawhara's own pricing (lib/discounts.ts) doesn't depend on this.
  const syncResult = await syncDiscountToShopify(discountId);
  await logAdminAction(admin.adminId, "discounts.shopify_sync", "discount", discountId, syncResult);

  revalidatePath("/admin/discounts");
  // Storefront pages show what discounts promise (offer boxes, collection lines, badges) and are
  // cached; refresh them all now so a paused/changed offer disappears everywhere at once.
  revalidatePath("/", "layout");
  revalidatePath(`/admin/discounts/${discountId}`);
  const shopifyWarning = describeDiscountSyncResult(syncResult) ?? undefined;
  return shopifyWarning ? { ok: true, shopifyWarning } : { ok: true };
}

/** Manual re-trigger for the admin detail page's "Synka till Shopify nu" button -- same
 * sync syncDiscountToShopify every save already runs, exposed on its own for retrying after a
 * transient Shopify failure without having to touch and re-save the form. */
export async function syncDiscountNow(discountId: string): Promise<ActionResult> {
  const admin = await requireFullAdminSession();
  const result = await syncDiscountToShopify(discountId);
  await logAdminAction(admin.adminId, "discounts.shopify_sync", "discount", discountId, result);
  revalidatePath(`/admin/discounts/${discountId}`);
  if (!result.ok) return { ok: false, error: result.error };
  const warning = describeDiscountSyncResult(result);
  return warning ? { ok: true, shopifyWarning: warning } : { ok: true };
}

export async function deleteDiscount(discountId: string, confirmed: boolean): Promise<ActionResult> {
  const admin = await requireFullAdminSession();
  if (!confirmed) return { ok: false, error: "Bekräfta för att radera permanent." };

  const { data: discount } = await supabaseService.from("discounts").select(`title, kind, shopify_discount_id:${ID_COLUMNS[activeStore()].discount}`).eq("id", discountId).maybeSingle();
  const { error } = await supabaseService.from("discounts").delete().eq("id", discountId);
  if (error) return { ok: false, error: error.message };

  await logAdminAction(admin.adminId, "discounts.delete", "discount", discountId, { title: discount?.title });

  let shopifyWarning: string | undefined;
  if (discount?.shopify_discount_id) {
    const result = await deactivateShopifyDiscount(discount.kind as "automatic" | "code", discount.shopify_discount_id);
    await logAdminAction(admin.adminId, "discounts.shopify_sync", "discount", discountId, result);
    if (!result.ok) shopifyWarning = `Raderad i Jawhara, men kunde inte avaktiveras i Shopify: ${result.error}`;
  }

  revalidatePath("/admin/discounts");
  // Storefront pages show what discounts promise (offer boxes, collection lines, badges) and are
  // cached; refresh them all now so a paused/changed offer disappears everywhere at once.
  revalidatePath("/", "layout");
  return shopifyWarning ? { ok: true, shopifyWarning } : { ok: true };
}
