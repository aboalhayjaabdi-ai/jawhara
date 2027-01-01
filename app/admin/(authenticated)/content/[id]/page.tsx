import { notFound } from "next/navigation";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { HtmlPageForm } from "@/components/admin/content-html-form";
import { FaqPageForm } from "@/components/admin/content-faq-form";
import { ContactPageForm } from "@/components/admin/content-contact-form";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function EditContentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createAuthServerClient();
  const { data: p } = await supabase.from("content_pages").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();

  return (
    <div className="adm-page-narrow">
      <PageHeader title={p.title} backHref="/admin/content" backLabel="Tillbaka till innehåll" subtitle={<>/pages/{p.handle}</>} />

      {p.type === "html" && <HtmlPageForm id={p.id} handle={p.handle} initialTitle={p.title} initialBodyHtml={p.body_html ?? ""} />}
      {p.type === "faq" && <FaqPageForm id={p.id} handle={p.handle} initialTitle={p.title} initialItems={p.faq_items ?? []} />}
      {p.type === "contact" && (
        <ContactPageForm id={p.id} handle={p.handle} initialTitle={p.title} initialIntro={p.contact_intro ?? ""} initialEmailNote={p.contact_email_note ?? ""} />
      )}
    </div>
  );
}
