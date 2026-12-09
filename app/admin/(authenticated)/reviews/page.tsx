import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { parseReviewsListFilters, applyReviewsListFilters } from "@/lib/admin/reviews-filters";
import { getReviewStats } from "@/lib/admin/review-stats";
import { ReviewsFilterBar } from "@/components/admin/reviews-filter-bar";
import { ReviewsTable, type ReviewRow } from "@/components/admin/reviews-table";
import { ReviewRequestEmailsToggle } from "@/components/admin/review-request-emails-toggle";
import { getReviewRequestEmailsEnabled } from "@/app/admin/(authenticated)/reviews/actions/settings";
import { PageHeader, Pagination, EmptyState, Banner, IndexTabs, pageHref } from "@/components/admin/ui";
import { IconPlus, IconSearch, IconStar } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recensioner" };

const PAGE_SIZE = 50;

export default async function AdminReviewsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filters = parseReviewsListFilters(sp);
  const page = Math.max(1, Number((Array.isArray(sp.page) ? sp.page[0] : sp.page) || "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const supabase = await createAuthServerClient();
  let query = supabase
    .from("reviews")
    .select(
      "id, product_id, rating, author_name, body, verified_buyer, status, source, merchant_reply_body, created_at, products(title)",
      { count: "exact" }
    );
  query = applyReviewsListFilters(query as any, filters);
  const { data: reviews, count, error } = await query.range(offset, offset + PAGE_SIZE - 1);

  if (error) console.error("[admin/reviews] list query failed", error);
  const [stats, requestEmailsEnabled] = await Promise.all([getReviewStats(), getReviewRequestEmailsEnabled()]);

  const rows: ReviewRow[] = (reviews ?? []).map((r: any) => ({
    id: r.id,
    productId: r.product_id,
    productTitle: r.products?.title ?? "(okänd produkt)",
    rating: r.rating,
    authorName: r.author_name,
    body: r.body,
    verifiedBuyer: r.verified_buyer,
    status: r.status,
    source: r.source,
    hasReply: Boolean(r.merchant_reply_body),
    createdAt: r.created_at,
  }));

  const total = count ?? 0;
  const hasNextPage = page * PAGE_SIZE < total;
  const rangeLabel = total > 0 ? `${offset + 1}–${Math.min(offset + rows.length, total)} av ${total}` : null;

  const stat = (label: string, value: string) => (
    <div className="min-w-0 px-4 py-3">
      <div className="text-xs text-gray-600">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-gray-900">{value}</div>
    </div>
  );

  const emptyState = error ? (
    <div className="p-4">
      <Banner tone="critical" title="Recensionerna kunde inte hämtas">
        Försök igen om en stund.
      </Banner>
    </div>
  ) : filters.q ? (
    <EmptyState icon={<IconSearch />} title={`Inga recensioner matchar "${filters.q}"`} description="Sök på författare, recensionstext eller kundens e-post." />
  ) : (
    <EmptyState icon={<IconStar />} title="Inga recensioner här" description={filters.status || filters.rating || filters.source || filters.verified != null ? "Byt flik eller ta bort filter för att se fler." : undefined} />
  );

  const tabs = [
    { label: "Alla", params: {} },
    { label: `Väntar${stats.pendingCount ? ` (${stats.pendingCount})` : ""}`, params: { status: "pending" } },
    { label: "Publicerade", params: { status: "approved" } },
    { label: "Avvisade", params: { status: "rejected" } },
  ];

  return (
    <div className="adm-page">
      <PageHeader
        title="Recensioner"
        actions={
          <Link href="/admin/reviews/new" className="adm-btn-primary">
            <IconPlus size={16} />
            Lägg till recension
          </Link>
        }
      />

      <section className="adm-card mb-4 grid grid-cols-2 sm:grid-cols-4 [&>*]:border-gray-100 [&>*:nth-child(odd)]:border-r sm:[&>*]:border-r sm:[&>*:last-child]:border-r-0 [&>*:nth-child(-n+2)]:border-b sm:[&>*:nth-child(-n+2)]:border-b-0">
        {stat("Snittbetyg", stats.avgRating != null ? `${stats.avgRating.toFixed(1).replace(".", ",")} ★` : "—")}
        {stat("Totalt", String(stats.total))}
        {stat("Väntar på granskning", String(stats.pendingCount))}
        {stat("Verifierade köp", stats.verifiedPercent != null ? `${stats.verifiedPercent.toFixed(0)} %` : "—")}
      </section>

      <div className="adm-card overflow-hidden">
        <IndexTabs basePath="/admin/reviews" sp={sp} tabs={tabs} match={["status"]} keep={["q", "rating", "source", "verified", "productId", "sort", "dir"]} label="Recensionsvyer" />
        <ReviewsFilterBar />
        <ReviewsTable reviews={rows} total={total} emptyState={emptyState} />
      </div>
      <Pagination prevHref={page > 1 ? pageHref("/admin/reviews", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/reviews", sp, page + 1) : null} label={rangeLabel} />

      <section className="adm-card adm-card-pad mt-4">
        <ReviewRequestEmailsToggle initialEnabled={requestEmailsEnabled} />
      </section>
    </div>
  );
}
