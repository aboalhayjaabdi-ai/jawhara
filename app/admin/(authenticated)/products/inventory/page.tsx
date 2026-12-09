import Link from "next/link";
import { getLowStockVariants } from "@/lib/admin/analytics";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function InventoryLowStockPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const threshold = Math.max(0, Number(one(sp.threshold) ?? "5") || 5);
  const page = Math.max(1, Number(one(sp.page) ?? "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const { rows, count } = await getLowStockVariants(threshold, PAGE_SIZE, offset);
  const hasNextPage = page * PAGE_SIZE < count;

  return (
    <div className="max-w-4xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/products" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
            ← Produkter
          </Link>
          <h1 className="mt-1 adm-page-title">Lågt lager</h1>
        </div>
        <Link href="/admin/products/inventory/history" className="adm-link text-[13px] font-medium">
          Lagerhistorik (hela butiken)
        </Link>
      </div>

      <form className="mb-4 flex items-center gap-2 text-sm">
        <label className="adm-label">Gräns</label>
        <input type="number" name="threshold" defaultValue={threshold} className="adm-input adm-input-sm w-20 px-2" />
        <button type="submit" className="adm-btn">
          Uppdatera
        </button>
      </form>

      <div className="mb-3 adm-card-title">{count} varianter med {threshold} eller färre i lager</div>

      <div className="adm-card">
        <table className="adm-table">
          <thead>
            <tr className="border-b border-gray-200 text-left adm-card-title">
              <th className="p-3">Produkt</th>
              <th className="p-3">Alternativ</th>
              <th className="p-3">Lagerantal</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.variantId} className="">
                <td className="p-3 font-medium text-gray-900">{v.title}</td>
                <td className="p-3 text-gray-500">{v.option ?? "—"}</td>
                <td className={`p-3 font-medium ${v.quantity <= 0 ? "text-rose-600" : "text-amber-600"}`}>{v.quantity}</td>
                <td className="p-3">
                  <a href={`/products/${v.productHandle}`} target="_blank" rel="noreferrer" className="adm-link text-xs">
                    Visa i butiken
                  </a>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="p-6 text-center text-sm text-gray-400">
                  Inga varianter under gränsen.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {(page > 1 || hasNextPage) && (
        <div className="mt-6 flex justify-center gap-6 text-xs font-semibold">
          {page > 1 && (
            <Link href={`/admin/products/inventory?threshold=${threshold}&page=${page - 1}`} className="text-gray-500 hover:text-gray-900">
              Föregående
            </Link>
          )}
          {hasNextPage && (
            <Link href={`/admin/products/inventory?threshold=${threshold}&page=${page + 1}`} className="text-gray-500 hover:text-gray-900">
              Nästa
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
