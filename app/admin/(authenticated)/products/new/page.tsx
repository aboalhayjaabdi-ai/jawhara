import { NewProductForm } from "@/components/admin/new-product-form";
import { PageHeader } from "@/components/admin/ui";

export default function NewProductPage() {
  return (
    <div className="adm-page-narrow">
      <PageHeader title="Ny produkt" backHref="/admin/products" backLabel="Tillbaka till produkter" />
      <NewProductForm />
    </div>
  );
}
