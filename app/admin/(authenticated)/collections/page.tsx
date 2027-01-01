import Link from "next/link";
import Image from "next/image";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { ListSearchInput } from "@/components/admin/list-controls";
import { PageHeader, Pagination, EmptyState, Banner, pageHref } from "@/components/admin/ui";
import { IconCollection, IconImage, IconPlus, IconSearch } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kollektioner" };

const PAGE_SIZE = 50;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function Thumb({ url }: { url: string | null }) {
  return (
    <div className="relative h-10 w-10 flex-shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
      {url ? <Image src={url} alt="" fill className="object-cover" sizes="40px" /> : <IconImage size={16} className="absolute inset-0 m-auto text-gray-400" />}
    </div>
  );
}

export default async function AdminCollectionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = one(sp.q).trim();
  const page = Math.max(1, Number(one(sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const supabase = await createAuthServerClient();
  let query = supabase.from("collections").select("id, title, handle, image_url, source, template_suffix, collection_products(count)", { count: "exact" });
  if (q) {
    // Title or handle; LIKE wildcards in the input are matched literally.
    const term = q.replace(/[\\%_]/g, "\\$&").replace(/[,()"]/g, " ");
    query = query.or(`title.ilike.%${term}%,handle.ilike.%${term}%`);
  }
  const { data: collections, count, error } = await query.order("title").range(offset, offset + PAGE_SIZE - 1);
  if (error) console.error("[admin/collections] list query failed", error);

  const total = count ?? 0;
  const hasNextPage = page * PAGE_SIZE < total;
  const rows = (collections ?? []).map((c) => ({
    ...c,
    productCount: Array.isArray(c.collection_products) ? ((c.collection_products[0] as { count?: number } | undefined)?.count ?? 0) : 0,
  }));
  const rangeLabel = total > 0 ? `${offset + 1}–${Math.min(offset + rows.length, total)} av ${total}` : null;
  const href = (id: string) => `/admin/collections/${id}`;
  const productsLabel = (n: number) => `${n} ${n === 1 ? "produkt" : "produkter"}`;

  return (
    <div className="adm-page">
      <PageHeader
        title="Kollektioner"
        actions={
          <Link href="/admin/collections/new" className="adm-btn-primary">
            <IconPlus size={16} />
            Skapa kollektion
          </Link>
        }
      />
      <div className="adm-card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-gray-200 px-3 py-2">
          <ListSearchInput placeholder="Sök titel eller handle…" />
        </div>

        {error ? (
          <div className="p-4">
            <Banner tone="critical" title="Kollektionerna kunde inte hämtas">
              Försök igen om en stund.
            </Banner>
          </div>
        ) : rows.length === 0 ? (
          q ? (
            <EmptyState icon={<IconSearch />} title={`Inga kollektioner matchar "${q}"`} description="Kontrollera stavningen eller sök på en del av titeln." />
          ) : (
            <EmptyState
              icon={<IconCollection />}
              title="Inga kollektioner ännu"
              description="Gruppera produkter i kollektioner för att visa dem tillsammans i webbutiken."
              action={
                <Link href="/admin/collections/new" className="adm-btn-primary">
                  Skapa kollektion
                </Link>
              }
            />
          )
        ) : (
          <>
            <ul className="divide-y divide-gray-100 md:hidden">
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={href(c.id)} prefetch={false} className="flex items-center gap-3 px-4 py-3 active:bg-gray-50">
                    <Thumb url={c.image_url} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-gray-900">{c.title}</div>
                      <div className="truncate text-xs text-gray-600">
                        {productsLabel(c.productCount)}
                        {c.template_suffix && ` · Mall: ${c.template_suffix}`}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="adm-scroll-x hidden md:block">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Kollektion</th>
                    <th className="text-right">Produkter</th>
                    <th className="hidden lg:table-cell">Handle</th>
                    <th>Mall</th>
                    <th className="hidden lg:table-cell">Källa</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id}>
                      <td className="max-w-[360px]">
                        <Link href={href(c.id)} prefetch={false} className="flex items-center gap-3 font-semibold text-gray-900 hover:underline">
                          <Thumb url={c.image_url} />
                          <span className="truncate">{c.title}</span>
                        </Link>
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums text-gray-700">{c.productCount}</td>
                      <td className="hidden max-w-[220px] truncate text-gray-600 lg:table-cell">{c.handle}</td>
                      <td className="whitespace-nowrap text-gray-600">{c.template_suffix || "Standard"}</td>
                      <td className="hidden whitespace-nowrap text-gray-600 lg:table-cell">{c.source === "shopify" ? "Shopify" : "Manuell"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      <Pagination prevHref={page > 1 ? pageHref("/admin/collections", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/collections", sp, page + 1) : null} label={rangeLabel} />
    </div>
  );
}
