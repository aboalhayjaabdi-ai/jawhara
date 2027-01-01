import { redirect } from "next/navigation";
import { getEmailTemplateById } from "@/lib/admin/email-templates";

// Moved to E-post → Mallar. Old links (e.g. in the activity log) still resolve by row id.
export default async function EmailTemplateMovedPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const template = /^[0-9a-f-]{36}$/i.test(id) ? await getEmailTemplateById(id).catch(() => null) : null;
  redirect(template ? `/admin/email/mallar/${template.key}` : `/admin/email/mallar/${encodeURIComponent(id)}`);
}
