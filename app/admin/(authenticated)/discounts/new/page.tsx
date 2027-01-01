import { NewDiscountForm } from "@/components/admin/new-discount-form";
import { PageHeader } from "@/components/admin/ui";

export default function NewDiscountPage() {
  return (
    <div className="adm-page-narrow">
      <PageHeader title="Ny rabatt" backHref="/admin/discounts" backLabel="Tillbaka till rabatter" />
      <NewDiscountForm />
    </div>
  );
}
