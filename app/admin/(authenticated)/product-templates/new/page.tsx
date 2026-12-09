import Link from "next/link";
import { ProductTemplateForm } from "@/components/admin/product-template-form";

export default function NewProductTemplatePage() {
  return (
    <div className="max-w-3xl">
      <Link href="/admin/product-templates" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Produktmallar
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Ny produktmall</h1>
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
