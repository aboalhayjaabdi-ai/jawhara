import { notFound } from "next/navigation";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { getDiscountStats } from "@/lib/admin/discount-stats";
import { DiscountForm, type DiscountFormInitial } from "@/components/admin/discount-form";
import { DiscountRedemptionsCard } from "@/components/admin/discount-redemptions-card";
import type { PickerItem } from "@/components/admin/discount-item-picker";
import { activeStore, ID_COLUMNS } from "@/lib/shopify/stores";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

async function resolveItems(itemType: string | null, itemIds: string[] | null): Promise<PickerItem[]> {
  if (!itemIds || itemIds.length === 0) return [];
  const table = itemType === "collection" ? "collections" : "products";
  const { data } = await supabaseService.from(table).select("title, shopify_id").in("shopify_id", itemIds);
  const byShopifyId = new Map((data ?? []).map((row) => [row.shopify_id as string, row.title as string]));
  return itemIds.map((id) => ({ shopifyId: id, title: byShopifyId.get(id) ?? `(okänt, Shopify-ID ${id})` }));
}

export default async function AdminDiscountDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createAuthServerClient();

  const { data: discount } = await supabase.from("discounts").select("*").eq("id", id).maybeSingle();
  if (!discount) notFound();

  const [buyItems, getItems, { data: collectionRows }, stats] = await Promise.all([
    resolveItems(discount.buy_item_type, discount.buy_item_ids),
    resolveItems(discount.get_item_type, discount.get_item_ids),
    supabase.from("collections").select("title, shopify_id").not("shopify_id", "is", null).order("title"),
    getDiscountStats(id),
  ]);

  const allCollections: PickerItem[] = (collectionRows ?? []).map((c) => ({ shopifyId: c.shopify_id as string, title: c.title }));

  const initial: DiscountFormInitial = {
    title: discount.title ?? "",
    kind: discount.kind,
    code: discount.code,
    status: discount.status,
    getPercentage: discount.get_percentage != null ? Number(discount.get_percentage) : null,
    buyQuantity: discount.buy_quantity,
    buyItemType: discount.buy_item_type,
    buyItems,
    getQuantity: discount.get_quantity,
    getItemType: discount.get_item_type,
    getItems,
    combinesWithOrder: discount.combines_with_order,
    combinesWithProduct: discount.combines_with_product,
    combinesWithShipping: discount.combines_with_shipping,
    usesPerOrderLimit: discount.uses_per_order_limit,
    usageLimit: discount.usage_limit,
    appliesOncePerCustomer: discount.applies_once_per_customer,
    startsAt: discount.starts_at,
    endsAt: discount.ends_at,
  };

  return (
    <div className="adm-page-narrow">
      <PageHeader title={discount.title} backHref="/admin/discounts" backLabel="Tillbaka till rabatter" />

      <div className="flex flex-col gap-4">
        <section className="adm-card adm-card-pad text-[13px]">
          <h2 className="adm-card-title mb-2">Shopify-synk</h2>
          {discount[ID_COLUMNS[activeStore()].discount] ? (
            <div className="space-y-1">
              <span className={discount.shopify_sync_status === "error" ? "adm-badge adm-badge-dot adm-badge-critical" : "adm-badge adm-badge-dot adm-badge-success"}>
                {discount.shopify_sync_status === "error" ? "Fel vid senaste synk" : "Synkad"}
              </span>
              <div className="text-xs text-gray-500">
                Shopify-id: {discount[ID_COLUMNS[activeStore()].discount]}
                {discount.shopify_synced_at && ` · ${new Date(discount.shopify_synced_at).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" })}`}
              </div>
              {discount.shopify_sync_error && <div className="text-xs text-[#c70a24]">{discount.shopify_sync_error}</div>}
            </div>
          ) : (
            <p className="text-gray-600">
              Inte synkad till Shopify ännu{discount.status === "draft" ? " (utkast – synkas när du aktiverar eller schemalägger den)." : "."}
            </p>
          )}
        </section>
        <DiscountForm discountId={id} initial={initial} allCollections={allCollections} />
        <DiscountRedemptionsCard stats={stats} />
      </div>
    </div>
  );
}
