import { ProductTemplateForm } from "@/components/admin/product-template-form";
import { PageHeader } from "@/components/admin/ui";

export default function NewProductTemplatePage() {
  return (
    <div className="adm-page-narrow">
      <PageHeader title="Ny produktmall" backHref="/admin/product-templates" backLabel="Tillbaka till produktmallar" />
      <ProductTemplateForm
        initial={{
          key: "",
          name: "",
          introParagraph: null,
          trustLines: null,
          uspBlock: null,
          faq: null,
          descriptionHeading: "Specifikationer",
          accordionRows: [],
          sizeGuideHref: null,
          offerMessage: null,
          showInventoryStatus: true,
          galleryLayout: "carousel",
        }}
      />
    </div>
  );
}
