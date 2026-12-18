import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { PageHeader, Pagination, pageHref } from "@/components/admin/ui";
import { INVENTORY_REASON_LABEL, InventoryMovementList } from "@/components/admin/inventory-movement-list";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lagerhistorik" };

const PAGE_SIZE = 50;
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export default async function InventoryHistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const reason = one(sp.reason);
  const from = one(sp.from);
  const to = one(sp.to);
  const page = Math.max(1, Number(one(sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const supabase = await createAuthServerClient();
  let query = supabase
    .from("inventory_movements")
    .select(
      "id, delta, reason, note, resulting_quantity, created_at, order_id, orders(order_number), product_variants(title, option1, option2, option3, product_id, products(handle, title))",
      { count: "exact" }
    );
  if (reason && INVENTORY_REASON_LABEL[reason]) query = query.eq("reason", reason);
  if (isDate(from)) query = query.gte("created_at", from!);
  if (isDate(to)) query = query.lte("created_at", `${to}T23:59:59`);
  query = query.order("created_at", { ascending: false }).order("id", { ascending: false });

  const { data: movements, count } = await query.range(offset, offset + PAGE_SIZE - 1);
  const total = count ?? 0;
  const hasNextPage = page * PAGE_SIZE < total;
  const rangeLabel = total > 0 ? `${offset + 1}–${offset + (movements?.length ?? 0)} av ${total}` : null;
  const filtered = !!(reason || from || to);

  const items = ((movements ?? []) as any[]).map((m) => {
    const variant = m.product_variants;
    const option = [variant?.option1, variant?.option2, variant?.option3].filter((o: string | null) => o && o !== "Default Title").join(" / ");
    return {
      id: m.id as string,
      createdAt: m.created_at as string,
      delta: m.delta as number,
      resultingQuantity: m.resulting_quantity as number | null,
      reason: m.reason as string,
      note: m.note as string | null,
      orderId: m.order_id as string | null,
      orderNumber: (m.orders?.order_number ?? null) as string | null,
      title: (variant?.products?.title ?? "Okänd produkt") as string,
      titleHref: variant?.product_id ? `/admin/products/${variant.product_id}` : null,
      subtitle: option || null,
    };
  });

  return (
    <div className="adm-page">
      <PageHeader title="Lagerhistorik" backHref="/admin/products/inventory" backLabel="Tillbaka till lågt lager" subtitle="Alla lagerförändringar i butiken, senaste först." />

      <section className="adm-card overflow-hidden">
        <form className="grid grid-cols-1 items-end gap-3 border-b border-gray-200 bg-gray-50 px-3 py-3 min-[420px]:grid-cols-2 md:grid-cols-[1fr_1fr_1fr_auto]">
          <label className="block">
            <span className="adm-label">Anledning</span>
            <select name="reason" defaultValue={reason ?? ""} className="adm-select w-full">
              <option value="">Alla</option>
              {Object.entries(INVENTORY_REASON_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="adm-label">Från och med</span>
            <input type="date" name="from" defaultValue={from ?? ""} className="adm-input w-full" />
          </label>
          <label className="block">
            <span className="adm-label">Till och med</span>
            <input type="date" name="to" defaultValue={to ?? ""} className="adm-input w-full" />
          </label>
          <button type="submit" className="adm-btn">
            Filtrera
          </button>
        </form>
        <div className="adm-card-header">
          <h2 className="adm-card-title">{total.toLocaleString("sv-SE")} händelser</h2>
          {filtered && (
            <Link href="/admin/products/inventory/history" className="adm-link text-xs">
              Rensa filter
            </Link>
          )}
        </div>
        <InventoryMovementList items={items} empty={filtered ? "Inga händelser matchar filtren." : "Inga händelser ännu."} />
      </section>
      <Pagination
        prevHref={page > 1 ? pageHref("/admin/products/inventory/history", sp, page - 1) : null}
        nextHref={hasNextPage ? pageHref("/admin/products/inventory/history", sp, page + 1) : null}
        label={rangeLabel}
      />
    </div>
  );
}
