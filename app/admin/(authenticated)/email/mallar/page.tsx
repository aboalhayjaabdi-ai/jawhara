import { PageHeader, ResourceList, Badge } from "@/components/admin/ui";
import { listStoredTemplates } from "@/lib/email/system/template-store";
import { AUTOMATIONS } from "@/lib/email/system/registry";

export const metadata = { title: "E-postmallar" };

const GROUPS: Record<string, string> = { order: "Order", delivery: "Leverans", return: "Returer och reklamationer", cart: "Övergivna varukorgar", post_purchase: "Efter köp", marketing: "Marknadsföring", support: "Kundservice" };

export default async function TemplatesPage() {
  const templates = await listStoredTemplates();
  const enabledFor = new Map<string, string[]>();
  for (const a of AUTOMATIONS) if (a.templateKey) enabledFor.set(a.templateKey, [...(enabledFor.get(a.templateKey) ?? []), a.name]);
  return (
    <>
      <PageHeader title="E-postmallar" subtitle="Texterna i alla mejl. Ändringar sparas som utkast och används först när du publicerar." />
      <div className="space-y-5">
        {Object.entries(GROUPS).map(([g, label]) => {
          const list = templates.filter((t) => t.def.group === g);
          if (!list.length) return null;
          return (
            <section key={g}>
              <h2 className="mb-2 text-[13px] font-semibold text-gray-900">{label}</h2>
              <ResourceList
                items={list.map((t) => ({
                  key: t.def.key,
                  href: `/admin/email/mallar/${t.def.key}`,
                  title: t.def.name,
                  meta: t.live.subject,
                  aside: t.hasDraftChanges ? <Badge tone="warning">Opublicerat utkast</Badge> : t.differsFromDefault ? <Badge>Anpassad</Badge> : undefined,
                }))}
              />
            </section>
          );
        })}
      </div>
    </>
  );
}
