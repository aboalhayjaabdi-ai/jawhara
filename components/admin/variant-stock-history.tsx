import { supabaseService } from "@/lib/supabase/service-client";
import { InventoryMovementList } from "@/components/admin/inventory-movement-list";

/**
 * Per-variant "Lagerhistorik" – reads the inventory_movements ledger (Phase 3) for every variant
 * on this product, newest first, so a variant's full stock-change history (sales, cancellations,
 * returns, received stock, manual corrections) is visible right on the product it belongs to.
 * Variants created before this ledger existed simply show no rows here – there is nothing to
 * backfill for history before the ledger was built.
 */
export async function VariantStockHistory({ variants }: { variants: { id: string; label: string }[] }) {
  if (variants.length === 0) return null;
  const variantIds = variants.map((v) => v.id);
  const labelById = new Map(variants.map((v) => [v.id, v.label]));

  const { data: movements } = await supabaseService
    .from("inventory_movements")
    .select("id, variant_id, delta, reason, note, resulting_quantity, order_id, created_at, orders(order_number)")
    .in("variant_id", variantIds)
    .order("created_at", { ascending: false })
    .limit(100);

  const items = ((movements ?? []) as any[]).map((m) => ({
    id: m.id,
    createdAt: m.created_at,
    delta: m.delta,
    resultingQuantity: m.resulting_quantity,
    reason: m.reason,
    note: m.note,
    orderId: m.order_id,
    orderNumber: m.orders?.order_number ?? null,
    title: labelById.get(m.variant_id) ?? "Variant",
  }));

  return (
    <section className="adm-card overflow-hidden">
      <div className="adm-card-header">
        <h2 className="adm-card-title">Lagerhistorik</h2>
        {items.length === 100 && <span className="text-xs text-gray-500">Senaste 100</span>}
      </div>
      <div className="max-h-[28rem] overflow-y-auto">
        <InventoryMovementList items={items} />
      </div>
    </section>
  );
}
