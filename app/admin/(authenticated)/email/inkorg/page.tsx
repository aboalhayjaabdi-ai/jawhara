import { PageHeader, IndexTabs, Pagination, pageHref, EmptyState } from "@/components/admin/ui";
import { ListSearchInput, FilterSelect } from "@/components/admin/list-controls";
import { InboxList, type InboxRow } from "@/components/admin/email/inbox-list";
import { listConversations, orderLabels } from "@/lib/email/admin/queries";
import { AI_CATEGORIES } from "@/lib/email/system/settings";
import { IconEmail } from "@/components/admin/icons";

export const metadata = { title: "Inkorg" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function InboxPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const { rows, hasMore } = await listConversations({ q: one(sp.q), view: one(sp.view), category: one(sp.category), priority: one(sp.priority), page });
  const labels = await orderLabels(rows.map((r) => r.order_id));
  const list: InboxRow[] = rows.map((r) => ({ ...r, orderLabel: r.order_id ? labels.get(r.order_id) ?? null : null }));

  return (
    <>
      <PageHeader title="Inkorg" subtitle="Kundmejl och kontaktformulär. Svar skickas från supportadressen och hamnar i samma tråd hos kunden." />
      <div className="adm-card overflow-hidden [&>nav]:flex-wrap [&>nav]:border-b-0">
      <IndexTabs
        basePath="/admin/email/inkorg"
        sp={sp}
        match={["view"]}
        keep={["q", "category", "priority"]}
        label="Vyer"
        tabs={[
          { label: "Öppna", params: {} },
          { label: "Olästa", params: { view: "unread" } },
          { label: "Behöver svar", params: { view: "needs_reply" } },
          { label: "AI-svar väntar", params: { view: "approval" } },
          { label: "Pågående", params: { view: "pending" } },
          { label: "Avslutade", params: { view: "closed" } },
          { label: "Arkiverade", params: { view: "archived" } },
          { label: "Alla", params: { view: "all" } },
        ]}
      />
      </div>
      <div className="my-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <ListSearchInput placeholder="Sök på namn, e-post, ordernummer eller text" />
        </div>
        <div className="flex flex-wrap gap-2">
          <FilterSelect label="Ärendetyp" param="category" options={AI_CATEGORIES} allLabel="Alla typer" />
          <FilterSelect label="Prioritet" param="priority" options={[["urgent", "Brådskande"], ["high", "Hög"], ["normal", "Normal"], ["low", "Låg"]]} allLabel="Alla prioriteter" />
        </div>
      </div>
      {list.length === 0 ? (
        <section className="adm-card">
          <EmptyState icon={<IconEmail />} title="Inga ärenden här" description={one(sp.q) ? "Inga träffar på sökningen." : "När kunder mejlar eller använder kontaktformuläret dyker ärendena upp här."} />
        </section>
      ) : (
        <InboxList rows={list} />
      )}
      <Pagination prevHref={page > 1 ? pageHref("/admin/email/inkorg", sp, page - 1) : null} nextHref={hasMore ? pageHref("/admin/email/inkorg", sp, page + 1) : null} label={`Sida ${page}`} />
    </>
  );
}
