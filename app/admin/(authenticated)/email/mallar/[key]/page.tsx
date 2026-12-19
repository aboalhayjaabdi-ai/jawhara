import { notFound } from "next/navigation";
import { PageHeader, Badge, Banner } from "@/components/admin/ui";
import { TemplateEditor } from "@/components/admin/email/template-editor";
import { getStoredTemplate } from "@/lib/email/system/template-store";
import { getEmailSettings } from "@/lib/email/system/settings";
import { AUTOMATIONS } from "@/lib/email/system/registry";
import { formatDateTime } from "@/components/admin/email/labels";

export const metadata = { title: "E-postmall" };

export default async function TemplatePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const [stored, settings] = await Promise.all([getStoredTemplate(key), getEmailSettings()]);
  if (!stored) notFound();
  const usedBy = AUTOMATIONS.filter((a) => a.templateKey === key).map((a) => a.name);
  return (
    <>
      <PageHeader
        backHref="/admin/email/mallar"
        title={stored.def.name}
        badges={stored.hasDraftChanges ? <Badge tone="warning">Opublicerat utkast</Badge> : <Badge tone="success">Publicerad</Badge>}
        subtitle={`${stored.def.description}${stored.publishedAt ? ` · Publicerad ${formatDateTime(stored.publishedAt)}` : ""}`}
      />
      {usedBy.length > 0 && (
        <Banner tone="info" className="mb-4">
          Används av: {usedBy.join(", ")}. Produkter, spårningsnummer, adresser och belopp fylls i automatiskt med riktiga uppgifter; förhandsvisningen använder riktiga produktbilder och exempeldata.
        </Banner>
      )}
      <TemplateEditor
        templateKey={key}
        draft={stored.draft}
        hasDraftChanges={stored.hasDraftChanges}
        differsFromDefault={stored.differsFromDefault}
        variables={stored.def.variables}
        hasButton={stored.def.sections.includes("button")}
        testRecipients={settings.testRecipients}
      />
    </>
  );
}
