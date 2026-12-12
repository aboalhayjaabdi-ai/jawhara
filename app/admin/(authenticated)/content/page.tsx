import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { PageHeader, ResourceList, EmptyState } from "@/components/admin/ui";
import { IconContent } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Innehåll" };

const TYPE_LABEL: Record<string, string> = { html: "Textsida", faq: "Vanliga frågor", contact: "Kontaktformulär" };

export default async function AdminContentPage() {
  const supabase = await createAuthServerClient();
  const { data: pages } = await supabase.from("content_pages").select("id, handle, title, type, updated_at").order("title");

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Innehåll" subtitle="Info- och policysidorna i webbutiken (/pages/…)." />
      <ResourceList
        items={(pages ?? []).map((p) => ({
          key: p.id,
          href: `/admin/content/${p.id}`,
          title: p.title,
          meta: `/pages/${p.handle} · ${TYPE_LABEL[p.type] ?? p.type}`,
          aside: <span className="hidden text-xs sm:inline">Ändrad {new Date(p.updated_at).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", timeZone: "Europe/Stockholm" })}</span>,
        }))}
        empty={<EmptyState icon={<IconContent />} title="Inga sidor hittades" />}
      />
    </div>
  );
}
