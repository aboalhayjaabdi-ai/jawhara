import { notFound } from "next/navigation";
import { getEmailTemplateById } from "@/lib/admin/email-templates";
import { EmailTemplateEditor } from "@/components/admin/email-template-editor";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function EditEmailTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const template = await getEmailTemplateById(id);
  if (!template) notFound();

  return (
    <div className="adm-page">
      <PageHeader title={template.name} backHref="/admin/email-templates" backLabel="Tillbaka till e-postmallar" />
      <EmailTemplateEditor
        // Remount when the stored draft changes (e.g. after "Återställ utkast"), so the form
        // shows the restored text instead of the stale local edits.
        key={JSON.stringify(template.draft)}
        id={template.id}
        draft={template.draft}
        hasUnpublishedChanges={template.hasUnpublishedChanges}
        publishedAt={template.publishedAt}
      />
    </div>
  );
}
