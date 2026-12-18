import Link from "next/link";
import { PageHeader, Badge, EmptyState, Pagination, pageHref } from "@/components/admin/ui";
import { ListSearchInput, FilterSelect } from "@/components/admin/list-controls";
import { listMessages } from "@/lib/email/admin/queries";
import { AUTOMATIONS } from "@/lib/email/system/registry";
import { MESSAGE_STATUS_LABEL, MESSAGE_STATUS_TONE, SENT_BY_LABEL, formatWhen } from "@/components/admin/email/labels";
import { IconEmail } from "@/components/admin/icons";

export const metadata = { title: "E-posthistorik" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const NAME = new Map(AUTOMATIONS.map((a) => [a.key, a.name]));

export default async function HistoryPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const orderParam = one(sp.order);
  const orderId = orderParam && /^[0-9a-f-]{36}$/i.test(orderParam) ? orderParam : undefined;
  const { rows, hasMore } = await listMessages({ q: one(sp.q), status: one(sp.status), direction: one(sp.direction), automation: one(sp.automation), orderId, page });
  return (
    <>
      <PageHeader title="E-posthistorik" subtitle="Alla mejl som skickats eller tagits emot, med leveransstatus. Inget skrivs över: omskick blir ett nytt mejl." />
      {orderId && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-gray-700">
          Visar mejl för en order.
          <Link href={`/admin/orders/${orderId}`} className="adm-link">
            Till ordern
          </Link>
          <Link href="/admin/email/historik" className="adm-link">
            Visa alla
          </Link>
        </div>
      )}
      <section className="adm-card mb-3 p-3">
        <div className="flex flex-col gap-2 md:flex-row md:items-end">
          <div className="min-w-0 flex-1">
            <ListSearchInput placeholder="Sök på mottagare, ämne, ordernummer eller text" />
          </div>
          <div className="grid grid-cols-2 gap-2 md:flex">
            <FilterSelect label="Status" param="status" options={Object.entries(MESSAGE_STATUS_LABEL)} allLabel="Alla" />
            <FilterSelect label="Riktning" param="direction" options={[["outbound", "Skickade"], ["inbound", "Mottagna"]]} allLabel="Alla" />
            <div className="col-span-2">
              <FilterSelect label="Automation" param="automation" options={AUTOMATIONS.map((a) => [a.key, a.name] as const)} allLabel="Alla" />
            </div>
          </div>
        </div>
      </section>
      {rows.length === 0 ? (
        <section className="adm-card">
          <EmptyState icon={<IconEmail />} title="Inga mejl" description="Mejl loggas här från och med att e-postsystemet driftsattes." />
        </section>
      ) : (
        <ul className="adm-card divide-y divide-gray-100 overflow-hidden">
          {rows.map((m) => (
            <li key={m.id}>
              <Link href={`/admin/email/historik/${m.id}`} prefetch={false} className="block px-4 py-3 hover:bg-gray-50">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-gray-900">{m.subject || "(inget ämne)"}</span>
                  <span className="flex-shrink-0 text-xs tabular-nums text-gray-500">{formatWhen(m.created_at)}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-gray-600">{m.direction === "inbound" ? `Från ${m.from_email}` : `Till ${m.to_email}`}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone={MESSAGE_STATUS_TONE[m.status] ?? "neutral"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>
                  {m.direction === "outbound" && <Badge>{SENT_BY_LABEL[m.sent_by] ?? m.sent_by}</Badge>}
                  {m.automation_key && <Badge>{NAME.get(m.automation_key) ?? m.automation_key}</Badge>}
                  {m.is_marketing && <Badge tone="info">Marknadsföring</Badge>}
                  {m.is_test && <Badge tone="warning">Test</Badge>}
                  {m.clicked_at && <Badge tone="success">Klickat</Badge>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination prevHref={page > 1 ? pageHref("/admin/email/historik", sp, page - 1) : null} nextHref={hasMore ? pageHref("/admin/email/historik", sp, page + 1) : null} label={`Sida ${page}`} />
    </>
  );
}
