import Link from "next/link";
import { listCustomersWithStats, searchCustomerIds } from "@/lib/admin/customer-stats";
import { parseCustomersListFilters, applyCustomersListFilters } from "@/lib/admin/customers-filters";
import { supabaseService } from "@/lib/supabase/service-client";
import { CustomersFilterBar } from "@/components/admin/customers-filter-bar";
import { CustomerSavedViewsBar } from "@/components/admin/customer-saved-views-bar";
import { CustomersTable, type CustomerRow } from "@/components/admin/customers-table";
import { PageHeader, Pagination, EmptyState, pageHref } from "@/components/admin/ui";
import { IconCustomer, IconDownload, IconPlus, IconSearch, IconUpload } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kunder" };

const PAGE_SIZE = 50;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function AdminCustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const filters = parseCustomersListFilters(sp);
  const page = Math.max(1, Number(one(sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const [all, searchMatches, { data: savedViewRows }] = await Promise.all([
    listCustomersWithStats(),
    searchCustomerIds(filters.q),
    supabaseService.from("customer_saved_views").select("id, name, filters").order("created_at"),
  ]);
  const filtered = applyCustomersListFilters(all, filters, searchMatches);
  const total = filtered.length;
  const pageRows = filtered.slice(offset, offset + PAGE_SIZE);
  const hasNextPage = page * PAGE_SIZE < total;

  const countries = Array.from(new Set(all.map((c) => c.country).filter((c): c is string => !!c))).sort((a, b) => a.localeCompare(b, "sv"));

  const rows: CustomerRow[] = pageRows.map((c) => ({
    id: c.id,
    name: [c.firstName, c.lastName].filter(Boolean).join(" "),
    email: c.email,
    phone: c.phone,
    tags: c.tags,
    acceptsMarketing: c.acceptsMarketing,
    source: c.source,
    anonymized: !!c.anonymizedAt,
    orderCount: c.orderCount,
    totalSpent: c.totalSpent,
    country: c.country,
  }));

  const exportParams = new URLSearchParams(Object.entries(sp).filter(([k]) => k !== "page").map(([k, v]) => [k, one(v)]));
  const rangeLabel = total > 0 ? `${offset + 1}–${Math.min(offset + rows.length, total)} av ${total}` : null;
  const filteredView = ["tag", "country", "acceptsMarketing", "noOrders", "minTotalSpent", "maxTotalSpent", "minOrderCount", "maxOrderCount"].some((k) => one(sp[k]));

  const emptyState = filters.q ? (
    <EmptyState icon={<IconSearch />} title={`Inga kunder matchar "${filters.q}"`} description="Sök på namn (stavfel tolereras), e-post eller telefonnummer i valfritt format." />
  ) : filteredView ? (
    <EmptyState icon={<IconCustomer />} title="Inga kunder i den här vyn" description="Ändra eller ta bort filter för att se fler kunder." />
  ) : (
    <EmptyState
      icon={<IconCustomer />}
      title="Inga kunder ännu"
      description="Kunder skapas automatiskt vid beställning, eller lägg till dem manuellt."
      action={
        <Link href="/admin/customers/new" className="adm-btn-primary">
          Lägg till kund
        </Link>
      }
    />
  );

  return (
    <div className="adm-page-wide">
      <PageHeader
        title="Kunder"
        subtitle={`${all.length.toLocaleString("sv-SE")} kunder`}
        actions={
          <>
            <a href={`/api/admin/customers/export?${exportParams.toString()}`} className="adm-btn" aria-label="Exportera CSV" title="Exportera CSV">
              <IconDownload size={16} />
              <span className="hidden sm:inline">Exportera</span>
            </a>
            <Link href="/admin/customers/import" className="adm-btn" aria-label="Importera CSV" title="Importera CSV">
              <IconUpload size={16} />
              <span className="hidden sm:inline">Importera</span>
            </Link>
            <Link href="/admin/customers/new" className="adm-btn-primary">
              <IconPlus size={16} />
              Lägg till kund
            </Link>
          </>
        }
      />
      <div className="adm-card overflow-hidden">
        <CustomerSavedViewsBar savedViews={savedViewRows ?? []} />
        <CustomersFilterBar countries={countries} />
        <CustomersTable customers={rows} total={total} emptyState={emptyState} />
      </div>
      <Pagination prevHref={page > 1 ? pageHref("/admin/customers", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/customers", sp, page + 1) : null} label={rangeLabel} />
    </div>
  );
}
