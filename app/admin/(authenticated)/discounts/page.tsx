import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { parseDiscountsListFilters, applyDiscountsListFilters } from "@/lib/admin/discounts-filters";
import { syncDiscountStatuses } from "@/lib/admin/discount-scheduler";
import { syncDiscountToShopify } from "@/lib/shopify/discount-sync";
import { DiscountsFilterBar } from "@/components/admin/discounts-filter-bar";
import { DiscountsTable, type DiscountRow } from "@/components/admin/discounts-table";
import { PageHeader, Pagination, EmptyState, Banner, IndexTabs, pageHref } from "@/components/admin/ui";
import { IconDiscount, IconPlus, IconSearch } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rabatter" };

const PAGE_SIZE = 50;

export default async function AdminDiscountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Keeps `status` in sync with starts_at/ends_at on every page load -- see
  // lib/admin/discount-scheduler.ts for why this is what makes scheduling real rather than cosmetic.
  // Also pushes exactly the discounts whose status just flipped (scheduled->active,
  // active/scheduled->expired) to Shopify -- in practice almost always empty, so this adds zero
  // extra Shopify calls to the common page load.
  const { changedIds } = await syncDiscountStatuses();
  await Promise.all(changedIds.map((id) => syncDiscountToShopify(id)));

  const sp = await searchParams;
  const filters = parseDiscountsListFilters(sp);
  const page = Math.max(1, Number((Array.isArray(sp.page) ? sp.page[0] : sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const supabase = await createAuthServerClient();
  let query = supabase
    .from("discounts")
    .select("id, title, kind, code, status, get_percentage, buy_quantity, get_quantity, starts_at, ends_at, usage_limit", { count: "exact" });
  query = applyDiscountsListFilters(query as any, filters);
  const { data: discounts, count, error } = await query.range(offset, offset + PAGE_SIZE - 1);
  if (error) console.error("[admin/discounts] list query failed", error);

  const ids = (discounts ?? []).map((d) => d.id);
  const { data: redemptionRows } = ids.length
    ? await supabaseService.from("discount_redemptions").select("discount_id").in("discount_id", ids)
    : { data: [] as { discount_id: string }[] };
  const redemptionCountById = new Map<string, number>();
  for (const r of redemptionRows ?? []) redemptionCountById.set(r.discount_id, (redemptionCountById.get(r.discount_id) ?? 0) + 1);

  const rows: DiscountRow[] = (discounts ?? []).map((d) => ({
    id: d.id,
    title: d.title ?? "(namnlös)",
    kind: d.kind as "automatic" | "code",
    code: d.code,
    status: d.status as DiscountRow["status"],
    shape: d.buy_quantity != null && d.get_quantity != null ? "bxgy" : d.get_percentage != null ? "order_percentage" : "other",
    getPercentage: d.get_percentage != null ? Number(d.get_percentage) : null,
    startsAt: d.starts_at,
    endsAt: d.ends_at,
    redemptionCount: redemptionCountById.get(d.id) ?? 0,
    usageLimit: d.usage_limit,
  }));

  const total = count ?? 0;
  const hasNextPage = page * PAGE_SIZE < total;
  const rangeLabel = total > 0 ? `${offset + 1}–${Math.min(offset + rows.length, total)} av ${total}` : null;

  const emptyState = error ? (
    <div className="p-4">
      <Banner tone="critical" title="Rabatterna kunde inte hämtas">
        Försök igen om en stund.
      </Banner>
    </div>
  ) : filters.q ? (
    <EmptyState icon={<IconSearch />} title={`Inga rabatter matchar "${filters.q}"`} description="Sök på rabattens titel eller kod." />
  ) : filters.status || filters.kind ? (
    <EmptyState icon={<IconDiscount />} title="Inga rabatter i den här vyn" description="Byt flik eller ta bort filter för att se fler rabatter." />
  ) : (
    <EmptyState
      icon={<IconDiscount />}
      title="Inga rabatter ännu"
      description="Skapa rabattkoder eller automatiska rabatter för webbutiken."
      action={
        <Link href="/admin/discounts/new" className="adm-btn-primary">
          Skapa rabatt
        </Link>
      }
    />
  );

  const tabs = [
    { label: "Alla", params: {} },
    { label: "Aktiva", params: { status: "active" } },
    { label: "Schemalagda", params: { status: "scheduled" } },
    { label: "Utkast", params: { status: "draft" } },
    { label: "Utgångna", params: { status: "expired" } },
  ];

  return (
    <div className="adm-page">
      <PageHeader
        title="Rabatter"
        actions={
          <Link href="/admin/discounts/new" className="adm-btn-primary">
            <IconPlus size={16} />
            Skapa rabatt
          </Link>
        }
      />
      <div className="adm-card overflow-hidden">
        <IndexTabs basePath="/admin/discounts" sp={sp} tabs={tabs} match={["status"]} keep={["q", "kind", "sort", "dir"]} label="Rabattvyer" />
        <DiscountsFilterBar />
        <DiscountsTable discounts={rows} total={total} emptyState={emptyState} />
      </div>
      <Pagination prevHref={page > 1 ? pageHref("/admin/discounts", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/discounts", sp, page + 1) : null} label={rangeLabel} />
    </div>
  );
}
