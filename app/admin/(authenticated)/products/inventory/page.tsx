import Link from "next/link";
import { getLowStockVariants } from "@/lib/admin/analytics";
import { PageHeader, Pagination, pageHref } from "@/components/admin/ui";
import { IconProduct } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lågt lager" };

const PAGE_SIZE = 50;

function stockBadge(q: number) {
  if (q < 0) return <span className="adm-badge adm-badge-critical">{q} i lager</span>;
  if (q === 0) return <span className="adm-badge adm-badge-critical">Slut i lager</span>;
  return <span className="adm-badge adm-badge-warning">{q} i lager</span>;
}

export default async function InventoryLowStockPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  // A threshold of 0 ("only sold out") is valid: it used to fall back to 5.
  const rawThreshold = Number.parseInt(one(sp.threshold) ?? "", 10);
  const threshold = Number.isFinite(rawThreshold) ? Math.min(Math.max(0, rawThreshold), 100000) : 5;
  const page = Math.max(1, Number(one(sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const { rows, count } = await getLowStockVariants(threshold, PAGE_SIZE, offset);
  const hasNextPage = page * PAGE_SIZE < count;
  const rangeLabel = count > 0 ? `${offset + 1}–${offset + rows.length} av ${count}` : null;

  return (
    <div className="adm-page">
      <PageHeader
        title="Lågt lager"
        backHref="/admin/products"
        backLabel="Tillbaka till produkter"
        subtitle={`${count} ${count === 1 ? "variant" : "varianter"} med ${threshold} eller färre i lager (aktiva produkter)`}
        actions={
          <Link href="/admin/products/inventory/history" className="adm-btn">
            Lagerhistorik
          </Link>
        }
      />

      <section className="adm-card overflow-hidden">
        <form className="flex flex-wrap items-end gap-2 border-b border-gray-200 px-3 py-2">
          <label className="block">
            <span className="adm-label">Visa varianter med högst</span>
            <span className="flex items-center gap-2">
              <input type="number" name="threshold" min={0} inputMode="numeric" defaultValue={threshold} className="adm-input w-24" />
              <span className="text-[13px] text-gray-600">i lager</span>
            </span>
          </label>
          <button type="submit" className="adm-btn">
            Uppdatera
          </button>
        </form>

        {rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-[13px] text-gray-500">Inga varianter under gränsen.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((v) => (
              <li key={v.variantId} className="flex items-center gap-3 px-4 py-2.5">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md border border-gray-200 bg-gray-50 text-gray-400">
                  <IconProduct className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={`/admin/products/${v.productId}`} prefetch={false} className="block truncate text-[13px] font-medium text-gray-900 hover:underline">
                    {v.title}
                  </Link>
                  <div className="truncate text-xs text-gray-500">{v.option ?? "Standard"}</div>
                </div>
                <div className="flex flex-shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                  {stockBadge(v.quantity)}
                  <a href={`/products/${v.productHandle}`} target="_blank" rel="noreferrer" className="adm-link hidden text-xs sm:inline">
                    Visa i butiken
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Pagination prevHref={page > 1 ? pageHref("/admin/products/inventory", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/products/inventory", sp, page + 1) : null} label={rangeLabel} />
    </div>
  );
}
