import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { listDelayCandidates, DELAY_NOTICE_CODE } from "@/lib/email/delay-notice";
import { DelayNoticeButton } from "@/components/admin/delay-notice-button";
import { Banner, PageHeader } from "@/components/admin/ui";
import { IconExternal } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Förseningar" };

function formatDay(ymd: string) {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" });
}

function lateBadge(daysLate: number) {
  if (daysLate > 0) return <span className="adm-badge adm-badge-critical">{daysLate} {daysLate === 1 ? "dag" : "dagar"} sen</span>;
  if (daysLate === 0) return <span className="adm-badge adm-badge-warning">Sista dagen idag</span>;
  return <span className="adm-badge adm-badge-warning">Sista dagen i morgon</span>;
}

/**
 * Förseningar: shipped orders whose latest delivery date (the range Shopify shows on the order) is
 * tomorrow or has passed, not yet e-mailed. Each parcel is checked on 17TRACK's website first; the
 * delay e-mail (with the discount code) is sent only for parcels that have not arrived.
 */
export default async function DelaysPage() {
  await requireAdmin();
  const rows = await listDelayCandidates();
  const allTracking = rows.flatMap((r) => r.trackingNumbers);
  const all17 = `https://t.17track.net/sv#nums=${allTracking.slice(0, 40).join(",")}`;

  return (
    <div className="adm-page">
      <PageHeader
        title="Förseningar"
        subtitle={rows.length > 0 ? `${rows.length} ${rows.length === 1 ? "order" : "ordrar"} att kolla` : undefined}
        actions={
          rows.length > 0 ? (
            <a href={all17} target="_blank" rel="noreferrer" className="adm-btn">
              <IconExternal className="h-4 w-4" />
              <span>Öppna alla på 17TRACK</span>
              <span className="text-gray-500">({Math.min(40, allTracking.length)})</span>
            </a>
          ) : undefined
        }
      />

      <Banner tone="info" className="mb-4">
        Skickade ordrar vars sista leveransdag i Shopify är i morgon eller har passerat. Kolla varje paket på 17TRACK först och skicka mejlet bara om paketet
        <strong> inte</strong> är levererat. Mejlet ber om ursäkt och ger koden <code className="font-semibold">{DELAY_NOTICE_CODE}</code> (20 %, en gång per kund). Varje
        order kan bara få mejlet en gång.
      </Banner>

      <section className="adm-card overflow-hidden">
        {rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-[13px] text-gray-500">Inga ordrar att kolla just nu.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((r) => (
              <li key={r.orderId} data-order={r.orderNumber} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={`/admin/orders/${r.orderId}`} prefetch={false} className="text-[13px] font-semibold text-gray-900 hover:underline">
                      {r.orderNumber}
                    </Link>
                    {lateBadge(r.daysLate)}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-gray-600">
                    {r.customerName} · Beställd {formatDay(r.orderedAt)} · Sista leveransdag {formatDay(r.latestDelivery)}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                    {r.trackingNumbers.map((t) => (
                      <a key={t} href={`https://t.17track.net/sv#nums=${encodeURIComponent(t)}`} target="_blank" rel="noreferrer" className="adm-link inline-flex items-center gap-1 font-mono text-xs">
                        {t}
                        <IconExternal className="h-3 w-3" />
                      </a>
                    ))}
                  </div>
                </div>
                <div className="flex-shrink-0 self-end sm:self-auto">
                  <DelayNoticeButton orderId={r.orderId} orderNumber={r.orderNumber} email={r.email} code={DELAY_NOTICE_CODE} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
