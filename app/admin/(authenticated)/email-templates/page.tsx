import { listEmailTemplates } from "@/lib/admin/email-templates";
import { PageHeader, ResourceList } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "E-postmallar" };

function formatDate(iso: string | null) {
  if (!iso) return "Aldrig publicerad";
  return `Publicerad ${new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" })}`;
}

export default async function AdminEmailTemplatesPage() {
  const templates = await listEmailTemplates();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="E-postmallar" subtitle="Mejlen som skickas till kunder. Ändringar når kunderna först när du publicerar." />
      <ResourceList
        items={templates.map((t) => ({
          key: t.id,
          href: `/admin/email-templates/${t.id}`,
          title: t.name,
          meta: formatDate(t.publishedAt),
          aside: t.hasUnpublishedChanges ? <span className="adm-badge adm-badge-warning">Opublicerade ändringar</span> : <span className="adm-badge adm-badge-success">Publicerad</span>,
        }))}
      />
    </div>
  );
}
