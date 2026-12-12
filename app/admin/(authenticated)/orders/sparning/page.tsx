import { requireAdmin } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { listOrdersForTracking } from "@/lib/fulfillment/item-tracking";
import { stockholmDate, addDays } from "@/lib/stockholm-time";
import { PageHeader, Banner } from "@/components/admin/ui";
import { TrackingEntry } from "@/components/admin/tracking-entry";

export const dynamic = "force-dynamic";
// Saving many shipments (each one a Shopify call, 17TRACK and an e-mail) runs as a Server Action of this page.
export const maxDuration = 300;
export const metadata = { title: "Spårningsnummer" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T12:00:00Z`).getTime());

/**
 * Ordrar → Spårningsnummer: every order placed in a period with each of its products, the tracking
 * number each product was shipped with shown right under it, and a field per product to enter one.
 * Pasted text (order number + tracking numbers, in free form) fills the fields; nothing is saved
 * until the summary has been confirmed. Saving uses the same path as the order page and the ERP API.
 */
export default async function TrackingEntryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await requireAdmin();
  const locale = admin.locale;
  const sp = await searchParams;
  const today = stockholmDate();
  let to = isDate(one(sp.to)) ? one(sp.to) : today;
  let from = isDate(one(sp.from)) ? one(sp.from) : addDays(to, -13);
  if (from > to) [from, to] = [to, from];
  const show = one(sp.show) === "all" ? "all" : "missing";

  const { orders, truncated } = await listOrdersForTracking({ from, to, show });

  return (
    <div className="adm-page">
      <PageHeader title={t(locale, "tracking.title")} subtitle={t(locale, "tracking.subtitle")} backHref="/admin/orders" backLabel={t(locale, "nav.orders")} />

      <form method="get" className="adm-card adm-card-pad mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="adm-label">{t(locale, "tracking.from")}</span>
          <input type="date" name="from" defaultValue={from} max={today} className="adm-input" />
        </label>
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="adm-label">{t(locale, "tracking.to")}</span>
          <input type="date" name="to" defaultValue={to} max={today} className="adm-input" />
        </label>
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="adm-label">{t(locale, "tracking.show")}</span>
          <select name="show" defaultValue={show} className="adm-select">
            <option value="missing">{t(locale, "tracking.showMissing")}</option>
            <option value="all">{t(locale, "tracking.showAll")}</option>
          </select>
        </label>
        <button type="submit" className="adm-btn">
          {t(locale, "tracking.apply")}
        </button>
      </form>

      {truncated && (
        <Banner tone="warning" className="mb-4">
          {t(locale, "tracking.truncated")}
        </Banner>
      )}

      <TrackingEntry key={`${from}|${to}|${show}`} orders={orders} locale={locale} emptyText={t(locale, show === "missing" ? "tracking.emptyMissing" : "tracking.empty")} />
    </div>
  );
}
