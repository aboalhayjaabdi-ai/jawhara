import { NewCustomerForm } from "@/components/admin/new-customer-form";
import { PageHeader } from "@/components/admin/ui";

export default function NewCustomerPage() {
  return (
    <div className="adm-page-narrow">
      <PageHeader title="Ny kund" backHref="/admin/customers" backLabel="Tillbaka till kunder" />
      <NewCustomerForm />
    </div>
  );
}
