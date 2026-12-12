import { notFound } from "next/navigation";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { ProductTemplateForm } from "@/components/admin/product-template-form";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function EditProductTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createAuthServerClient();
  const { data: t } = await supabase.from("product_templates").select("*").eq("id", id).maybeSingle();
  if (!t) notFound();

  return (
    <div className="adm-page-narrow">
      <PageHeader title={t.name} backHref="/admin/product-templates" backLabel="Tillbaka till produktmallar" />
      <ProductTemplateForm
        id={t.id}
        initial={{
          key: t.key,
          name: t.name,
          introParagraph: t.intro_paragraph,
          trustLines: t.trust_lines,
          uspBlock: t.usp_block,
          faq: t.faq,
          descriptionHeading: t.description_heading,
          accordionRows: t.accordion_rows ?? [],
          sizeGuideHref: t.size_guide_href,
          offerMessage: t.offer_message,
          showInventoryStatus: t.show_inventory_status,
          galleryLayout: t.gallery_layout,
        }}
      />
    </div>
  );
}
