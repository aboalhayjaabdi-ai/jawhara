import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { requireAdmin } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { parseOrdersListFilters, applyOrdersListFilters, resolveCarrierOrderIds, ordersListSource } from "@/lib/admin/orders-filters";
import { OrdersFilterBar } from "@/components/admin/orders-filter-bar";
import { OrdersTable, type OrderRow } from "@/components/admin/orders-table";
import { OrdersExportPanel } from "@/components/admin/orders-export-panel";
import { SyncShopifyButton } from "@/components/admin/sync-shopify-button";
import { PageHeader, Pagination, EmptyState, Banner, pageHref } from "@/components/admin/ui";
import { IconOrders, IconPlus, IconSearch } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ordrar" };

const PAGE_SIZE = 50;

type SP = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined) {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** Shopify-style saved views over the same filters the filter bar sets. */
const FULL_TABS = [
  { label: "Alla", params: {} },
  { label: "Att fulfill", params: { status: "PAID", fulfillment: "UNFULFILLED" } },
  { label: "Ej fulfilled", params: { fulfillment: "UNFULFILLED" } },
  { label: "Obetalda", params: { status: "UNPAID" } },
  { label: "Fulfilled", params: { fulfillment: "FULFILLED" } },
  { label: "Borttagna", params: { view: "hidden" } },
] as const;

function tabHref(sp: SP, params: Record<string, string>) {
  // A tab is a fresh view: keep the search text and sort order, reset every other filter.
  const next = new URLSearchParams();
  for (const k of ["q", "sort", "dir"]) if (one(sp[k])) next.set(k, one(sp[k]));
  for (const [k, v] of Object.entries(params)) next.set(k, v);
  const qs = next.toString();
  return qs ? `/admin/orders?${qs}` : "/admin/orders";
}

function isTabActive(sp: SP, params: Record<string, string>) {
  return ["status", "fulfillment", "view"].every((k) => {
    const current = one(sp[k]);
    return (k === "view" && current === "active" ? "" : current) === (params[k] ?? "");
  });
}

function Tabs({ tabs, sp }: { tabs: readonly { label: string; params: Record<string, string> }[]; sp: SP }) {
  return (
    <nav className="adm-tabs border-b border-gray-200" aria-label="Ordervyer">
      {tabs.map((tab) => (
        <Link key={tab.label} href={tabHref(sp, tab.params)} prefetch={false} aria-current={isTabActive(sp, tab.params) ? "page" : undefined} className="adm-tab">
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const admin = await requireAdmin();
  const isFulfillmentStaff = admin.role === "fulfillment_staff";
  const locale = admin.locale;
  // The restricted role never sees hidden/cancelled-order management, exports, syncing, or manual
  // order creation (see lib/admin/permissions.ts + the per-action requireFullAdmin() guards) --
  // "view" is forced to the default "active" list regardless of any query string.
  const filters = parseOrdersListFilters(sp);
  if (isFulfillmentStaff) {
    filters.view = "active";
    filters.carrier = undefined;
    filters.provider = undefined;
    filters.status = undefined;
  }
  const page = Math.max(1, Number(one(sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const supabase = await createAuthServerClient();

  const [carrierOrderIds, carrierRows] = await Promise.all([
    filters.carrier ? resolveCarrierOrderIds(filters.carrier) : Promise.resolve(undefined),
    // Real carrier names seen in fulfillments, for the filter dropdown -- never a hardcoded list.
    isFulfillmentStaff ? Promise.resolve({ data: [] as { tracking_company: string | null }[] }) : supabaseService.from("fulfillments").select("tracking_company").not("tracking_company", "is", null),
  ]);

  let query = ordersListSource(
    supabase,
    filters,
    "id, order_number, email, currency_code, financial_status, fulfillment_status, total_price, created_at, source, cancelled_at, is_test_order, customers(first_name, last_name), shipping:addresses!orders_shipping_address_id_fkey(first_name, last_name), order_items(count), fulfillments(tracking_company)",
    { count: "exact" }
  );
  query = applyOrdersListFilters(query, filters, carrierOrderIds);
  const { data: orders, count, error } = await query.range(offset, offset + PAGE_SIZE - 1);
  if (error) console.error("[admin/orders] list query failed", error);

  const carriers = [...new Set((carrierRows.data ?? []).map((r) => r.tracking_company as string))].sort();

  const total = count ?? 0;
  const hasNextPage = page * PAGE_SIZE < total;

  const rows: OrderRow[] = (orders ?? []).map((o: any) => ({
    id: o.id,
    order_number: o.order_number,
    created_at: o.created_at,
    // Fulfillment staff never receive payment details or e-mail addresses in the client payload.
    email: isFulfillmentStaff ? null : o.email,
    total_price: isFulfillmentStaff ? null : o.total_price,
    currency_code: o.currency_code,
    financial_status: isFulfillmentStaff ? null : o.financial_status,
    fulfillment_status: o.fulfillment_status,
    source: o.source,
    cancelled_at: o.cancelled_at,
    // The linked customer's name, else the shipping recipient's (guest checkouts have no customer).
    customerName:
      [o.customers?.first_name, o.customers?.last_name].filter(Boolean).join(" ") || [o.shipping?.first_name, o.shipping?.last_name].filter(Boolean).join(" ") || null,
    itemCount: o.order_items?.[0]?.count ?? 0,
    carrier: isFulfillmentStaff ? null : ((o.fulfillments ?? []).find((f: any) => f.tracking_company)?.tracking_company ?? null),
    isTestOrder: !!o.is_test_order,
  }));

  const returnQuery = new URLSearchParams(Object.entries(sp).map(([k, v]) => [k, one(v)])).toString();
  const rangeLabel = total > 0 ? `${offset + 1}–${Math.min(offset + rows.length, total)} av ${total}` : null;
  const pagination = (
    <Pagination prevHref={page > 1 ? pageHref("/admin/orders", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/orders", sp, page + 1) : null} label={rangeLabel} />
  );

  const searching = !!filters.q;
  const filtered = searching || ["status", "fulfillment", "provider", "carrier", "date", "from", "to", "customerId"].some((k) => one(sp[k]));
  const emptyState = error ? (
    <div className="p-4">
      <Banner tone="critical" title="Ordrarna kunde inte hämtas">
        Försök igen om en stund. Om felet kvarstår, kontrollera sökningen eller filtren.
      </Banner>
    </div>
  ) : searching ? (
    <EmptyState icon={<IconSearch />} title={`Inga ordrar matchar "${filters.q}"`} description="Sök på ordernummer, kundens namn, e-post, telefon, adress, postnummer, spårningsnummer eller SKU." />
  ) : filtered ? (
    <EmptyState icon={<IconOrders />} title="Inga ordrar matchar filtren" description="Ändra eller ta bort filter för att se fler ordrar." />
  ) : filters.view === "hidden" ? (
    <EmptyState icon={<IconOrders />} title="Inga borttagna ordrar" description="Ordrar du tar bort från listan hamnar här och kan återställas." />
  ) : (
    <EmptyState icon={<IconOrders />} title={t(locale, "orders.empty")} />
  );

  if (isFulfillmentStaff) {
    const staffTabs: { label: string; params: Record<string, string> }[] = [
      { label: t(locale, "orders.filter.all"), params: {} },
      { label: t(locale, "orders.filter.unfulfilled"), params: { fulfillment: "UNFULFILLED" } },
      { label: t(locale, "orders.filter.partiallyFulfilled"), params: { fulfillment: "PARTIALLY_FULFILLED" } },
      { label: t(locale, "orders.filter.fulfilled"), params: { fulfillment: "FULFILLED" } },
    ];
    return (
      <div className="adm-page-wide">
        <PageHeader
          title={t(locale, "orders.title")}
          actions={
            <Link href="/admin/orders/sparning" prefetch={false} className="adm-btn-primary">
              {t(locale, "tracking.nav")}
            </Link>
          }
        />
        <div className="adm-card overflow-hidden">
          <Tabs tabs={staffTabs} sp={sp} />
          <OrdersFilterBar mode="fulfillment" locale={locale} />
          <OrdersTable orders={rows} total={total} mode="fulfillment" locale={locale} returnQuery={returnQuery} emptyState={emptyState} groupByDate={filters.sort !== "total_price"} />
        </div>
        {pagination}
      </div>
    );
  }

  return (
    <div className="adm-page-wide">
      <PageHeader
        title="Ordrar"
        actions={
          <>
            <Link href="/admin/orders/sparning" prefetch={false} className="adm-btn">
              Spårningsnummer
            </Link>
            <SyncShopifyButton />
            <OrdersExportPanel matchingCount={total} />
            <Link href="/admin/orders/new" className="adm-btn-primary">
              <IconPlus size={16} />
              Skapa order
            </Link>
          </>
        }
      />

      <div className="adm-card overflow-hidden">
        <Tabs tabs={FULL_TABS} sp={sp} />
        <OrdersFilterBar carriers={carriers} />
        <OrdersTable orders={rows} total={total} viewingHidden={filters.view === "hidden"} returnQuery={returnQuery} emptyState={emptyState} groupByDate={filters.sort !== "total_price"} />
      </div>
      {pagination}
    </div>
  );
}
