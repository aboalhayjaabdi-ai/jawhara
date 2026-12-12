import { CsvImportWizard } from "@/components/admin/csv-import-wizard";
import { PageHeader } from "@/components/admin/ui";

export default function ProductsImportPage() {
  return (
    <div className="adm-page">
      <PageHeader title="Importera produkter (CSV)" backHref="/admin/products" backLabel="Tillbaka till produkter" />
      <CsvImportWizard />
    </div>
  );
}
