import { ManualOrderForm } from "@/components/admin/manual-order-form";
import { PageHeader } from "@/components/admin/ui";

export default function NewOrderPage() {
  return (
    <div className="adm-page-narrow">
      <PageHeader title="Ny order" backHref="/admin/orders" backLabel="Tillbaka till ordrar" />
      <ManualOrderForm />
    </div>
  );
}
