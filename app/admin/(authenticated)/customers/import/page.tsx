import { CustomersCsvImportWizard } from "@/components/admin/customers-csv-import-wizard";
import { PageHeader } from "@/components/admin/ui";

export default function CustomersImportPage() {
  return (
    <div className="adm-page">
      <PageHeader title="Importera kunder (CSV)" backHref="/admin/customers" backLabel="Tillbaka till kunder" />
      <CustomersCsvImportWizard />
    </div>
  );
}
