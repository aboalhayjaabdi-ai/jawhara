import Link from "next/link";
import { PageHeader, Banner, Badge, EmptyState, Pagination, pageHref, IndexTabs } from "@/components/admin/ui";
import { listAbandoned } from "@/lib/email/admin/queries";
import { getEmailSettings } from "@/lib/email/system/settings";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { formatSek } from "@/lib/email/system/format";
import { formatDateTime } from "@/components/admin/email/labels";
import { IconOrders } from "@/components/admin/icons";

export const metadata = { title: "Övergivna varukorgar" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const STATUS: Record<string, [string, "success" | "warning" | "critical" | "info" | "neutral"]> = {
  tracking: ["Bevakas", "neutral"],
  scheduled: ["Påminnelse schemalagd", "info"],
  reminded_1: ["Påmind 1 gång", "info"],
  reminded_2: ["Påmind 2 gånger", "info"],
  recovered: ["Köpt", "success"],
  stopped: ["Stoppad", "neutral"],
  ineligible: ["Inget samtycke", "neutral"],
  expired: ["Avslutad", "neutral"],
};

export default async function CartsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [{ rows, hasMore }, settings, ac1] = await Promise.all([listAbandoned({ status: one(sp.status), page }), getEmailSettings(), getAutomationState("abandoned_cart_1")]);
  return (
    <>
      <PageHeader title="Övergivna varukorgar" subtitle="Kassor från Shopify som inte slutfördes. Två påminnelser: efter 1 timme och efter 24 timmar." />
      <div className="mb-4 space-y-3">
        {!settings.abandonedCart.shopifyEmailsDisabled && (
          <Banner tone="warning" title="Bekräfta att Shopifys egna påminnelser är avstängda">
            Shopify kan skicka egna mejl om övergivna kassor. Stäng av dem i Shopify (Marknadsföring → Automatiseringar) och bekräfta under <Link href="/admin/email/installningar#varukorgar" className="adm-link">Inställningar</Link>, annars skickas inga påminnelser härifrån (kunden ska aldrig få dubbla mejl).
          </Banner>
        )}
        {!ac1?.enabled && <Banner tone="info">Påminnelserna är avstängda. Kassor synkas inte förrän den första påminnelsen är aktiverad under Automatiseringar.</Banner>}
        <Banner tone="info">
          Påminnelser skickas bara till kunder som har godkänt marknadsföring, stoppas direkt vid köp eller avregistrering, och lager och pris kontrolleras precis före utskick. Rabatt: {settings.abandonedCart.discountEnabled ? "på" : "av"}.
        </Banner>
      </div>
      <div className="adm-card mb-3 overflow-hidden [&>nav]:flex-wrap [&>nav]:border-b-0">
        <IndexTabs
          basePath="/admin/email/varukorgar"
          sp={sp}
          match={["status"]}
          label="Status"
          tabs={[
            { label: "Alla", params: {} },
            { label: "Schemalagda", params: { status: "scheduled" } },
            { label: "Påminda", params: { status: "reminded_1" } },
            { label: "Köpta", params: { status: "recovered" } },
            { label: "Stoppade", params: { status: "stopped" } },
            { label: "Utan samtycke", params: { status: "ineligible" } },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <section className="adm-card">
          <EmptyState icon={<IconOrders />} title="Inga övergivna kassor" description="När synkningen är igång visas kassor från de senaste dagarna här." />
        </section>
      ) : (
        <ul className="adm-card divide-y divide-gray-100 overflow-hidden">
          {rows.map((r) => {
            const [label, tone] = STATUS[r.status] ?? [r.status, "neutral"];
            const items = (Array.isArray(r.line_items) ? r.line_items : []) as Array<{ title: string; quantity: number }>;
            return (
              <li key={r.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 break-all text-[13px] font-semibold text-gray-900">{r.customer_name || r.email || "Okänd kund"}</span>
                  <Badge tone={tone}>{label}</Badge>
                  {r.attributed_reminder && <Badge tone="success">Via påminnelse {r.attributed_reminder}</Badge>}
                  <span className="ml-auto text-[13px] font-medium tabular-nums">{formatSek(r.total)}</span>
                </div>
                <div className="mt-0.5 text-xs text-gray-600">
                  {items.map((i) => `${i.quantity} × ${i.title}`).join(", ") || "–"}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                  <span>Övergiven {formatDateTime(r.abandoned_at)}</span>
                  {r.reminder1_sent_at && <span>Påminnelse 1: {formatDateTime(r.reminder1_sent_at)}</span>}
                  {r.reminder2_sent_at && <span>Påminnelse 2: {formatDateTime(r.reminder2_sent_at)}</span>}
                  {r.last_clicked_at && <span>Klickade {formatDateTime(r.last_clicked_at)}</span>}
                  {r.stop_reason && <span>{r.stop_reason}</span>}
                  {r.recovered_order_id && (
                    <Link href={`/admin/orders/${r.recovered_order_id}`} prefetch={false} className="adm-link">
                      Order {r.recovered_revenue ? `(${formatSek(r.recovered_revenue)})` : ""}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination prevHref={page > 1 ? pageHref("/admin/email/varukorgar", sp, page - 1) : null} nextHref={hasMore ? pageHref("/admin/email/varukorgar", sp, page + 1) : null} label={`Sida ${page}`} />
    </>
  );
}
