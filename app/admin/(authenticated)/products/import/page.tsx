import Link from "next/link";
import { CsvImportWizard } from "@/components/admin/csv-import-wizard";

export default function ProductsImportPage() {
  return (
    <div className="max-w-4xl">
      <Link href="/admin/products" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Produkter
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Importera produkter (CSV)</h1>
      <CsvImportWizard />
    </div>
  );
}
