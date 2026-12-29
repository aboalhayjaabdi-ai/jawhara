import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { mediaUrl } from "@/lib/supabase/media";
import { requireAdmin } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { parseProductsListFilters, applyProductsListFilters, productsListSource } from "@/lib/admin/products-filters";
import { ProductsFilterBar } from "@/components/admin/products-filter-bar";
import { ProductsTable, type ProductRow } from "@/components/admin/products-table";
import { PageHeader, Pagination, EmptyState, Banner, IndexTabs, pageHref } from "@/components/admin/ui";
import { IconPlus, IconProduct, IconSearch, IconDownload, IconUpload } from "@/components/admin/icons";
import { isRestrictedRole } from "@/lib/admin/permissions";
import { supabaseService } from "@/lib/supabase/service-client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Produkter" };

const PAGE_SIZE = 50;
const LOW_STOCK_THRESHOLD = 5;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const admin = await requireAdmin();
  const isFulfillmentStaff = isRestrictedRole(admin.role);
  const locale = admin.locale;
  const filters = parseProductsListFilters(sp);
  const page = Math.max(1, Number(one(sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  // Restricted roles get no database access with their own session (is_admin() is admin-only,
  // migration 0098); the server reads for them and strips prices and totals before rendering.
  const supabase = (isFulfillmentStaff ? supabaseService : await createAuthServerClient()) as unknown as Awaited<ReturnType<typeof createAuthServerClient>>;

  const { data: collections } = isFulfillmentStaff ? { data: [] } : await supabase.from("collections").select("id, title").order("title");

  // stockLevel/collectionId can't be expressed as a plain `products` predicate -- resolve the
  // matching product ids first, then feed them into applyProductsListFilters as a base id set.
  let baseIds: string[] | undefined;
  if (filters.collectionId) {
    const { data } = await supabase.from("collection_products").select("product_id").eq("collection_id", filters.collectionId);
    baseIds = (data ?? []).map((r) => r.product_id);
  }
  if (filters.stockLevel) {
    let variantQuery = supabase.from("product_variants").select("product_id, inventory_quantity, inventory_tracked");
    if (filters.stockLevel === "untracked") variantQuery = variantQuery.eq("inventory_tracked", false);
    else variantQuery = variantQuery.eq("inventory_tracked", true).lte("inventory_quantity", filters.stockLevel === "out" ? 0 : LOW_STOCK_THRESHOLD);
    const { data } = await variantQuery;
    const stockIds = new Set((data ?? []).map((r) => r.product_id));
    baseIds = baseIds ? baseIds.filter((id) => stockIds.has(id)) : Array.from(stockIds);
  }

  let query = productsListSource(supabase, filters, "id, title, handle, status, vendor, source, created_at, media(storage_path, position), product_variants(price, inventory_quantity, inventory_tracked)", {
    count: "exact",
  });
  query = applyProductsListFilters(query, filters, baseIds);
  const { data: products, count, error } = await query.range(offset, offset + PAGE_SIZE - 1);
  if (error) console.error("[admin/products] list query failed", error);

  const total = count ?? 0;
  const hasNextPage = page * PAGE_SIZE < total;

  const rows: ProductRow[] = (products ?? []).map((p: any) => {
    const variants = p.product_variants ?? [];
    const prices = variants.map((v: any) => Number(v.price));
    const sortedMedia = [...(p.media ?? [])].sort((a: any, b: any) => a.position - b.position);
    return {
      id: p.id,
      title: p.title,
      handle: p.handle,
      status: p.status,
      vendor: isFulfillmentStaff ? null : p.vendor,
      source: p.source,
      thumbnailUrl: sortedMedia[0] ? mediaUrl(sortedMedia[0].storage_path) : null,
      variantCount: variants.length,
      minPrice: isFulfillmentStaff || !prices.length ? null : Math.min(...prices),
      maxPrice: isFulfillmentStaff || !prices.length ? null : Math.max(...prices),
      totalInventory: isFulfillmentStaff ? 0 : variants.filter((v: any) => v.inventory_tracked !== false).reduce((sum: number, v: any) => sum + (v.inventory_quantity ?? 0), 0),
      inventoryTracked: variants.some((v: any) => v.inventory_tracked !== false),
    };
  });

  const exportParams = new URLSearchParams(Object.entries(sp).filter(([k]) => k !== "page").map(([k, v]) => [k, one(v)]));
  const rangeLabel = total > 0 ? `${offset + 1}–${Math.min(offset + rows.length, total)} av ${total}` : null;
  const pagination = (
    <Pagination prevHref={page > 1 ? pageHref("/admin/products", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/products", sp, page + 1) : null} label={rangeLabel} />
  );

  const filtered = ["status", "collectionId", "stockLevel", "vendor"].some((k) => one(sp[k]));
  const emptyState = error ? (
    <div className="p-4">
      <Banner tone="critical" title="Produkterna kunde inte hämtas">
        Försök igen om en stund.
      </Banner>
    </div>
  ) : filters.q ? (
    <EmptyState icon={<IconSearch />} title={`Inga produkter matchar "${filters.q}"`} description="Sök på titel, SKU, streckkod, variant (t.ex. storlek eller färg), tagg, leverantör eller produkt-ID." />
  ) : filtered ? (
    <EmptyState icon={<IconProduct />} title="Inga produkter matchar filtren" description="Ändra eller ta bort filter för att se fler produkter." />
  ) : (
    <EmptyState
      icon={<IconProduct />}
      title={t(locale, "products.empty")}
      action={
        !isFulfillmentStaff && (
          <Link href="/admin/products/new" className="adm-btn-primary">
            Lägg till produkt
          </Link>
        )
      }
    />
  );

  const tabs = [
    { label: isFulfillmentStaff ? t(locale, "orders.filter.all") : "Alla", params: {} },
    { label: isFulfillmentStaff ? t(locale, "products.status.active") : "Aktiva", params: { status: "active" } },
    { label: isFulfillmentStaff ? t(locale, "products.status.draft") : "Utkast", params: { status: "draft" } },
    { label: isFulfillmentStaff ? t(locale, "products.status.archived") : "Arkiverade", params: { status: "archived" } },
  ];

  if (isFulfillmentStaff) {
    return (
      <div className="adm-page-wide">
        <PageHeader title={t(locale, "products.title")} subtitle={t(locale, "common.viewOnlyNotice")} />
        <div className="adm-card overflow-hidden">
          <IndexTabs basePath="/admin/products" sp={sp} tabs={tabs} match={["status"]} label={t(locale, "products.title")} />
          <ProductsFilterBar mode="fulfillment" locale={locale} />
          <ProductsTable products={rows} total={total} mode="fulfillment" locale={locale} emptyState={emptyState} />
        </div>
        {pagination}
      </div>
    );
  }

  return (
    <div className="adm-page-wide">
      <PageHeader
        title="Produkter"
        actions={
          <>
            <a href={`/api/admin/products/export?${exportParams.toString()}`} className="adm-btn" aria-label="Exportera CSV" title="Exportera CSV">
              <IconDownload size={16} />
              <span className="hidden sm:inline">Exportera</span>
            </a>
            <Link href="/admin/products/import" className="adm-btn" aria-label="Importera CSV" title="Importera CSV">
              <IconUpload size={16} />
              <span className="hidden sm:inline">Importera</span>
            </Link>
            <Link href="/admin/products/new" className="adm-btn-primary">
              <IconPlus size={16} />
              Lägg till produkt
            </Link>
          </>
        }
      />
      <div className="adm-card overflow-hidden">
        <IndexTabs basePath="/admin/products" sp={sp} tabs={tabs} match={["status"]} label="Produktvyer" />
        <ProductsFilterBar collections={collections ?? []} />
        <ProductsTable products={rows} total={total} collections={collections ?? []} emptyState={emptyState} />
      </div>
      {pagination}
    </div>
  );
}
