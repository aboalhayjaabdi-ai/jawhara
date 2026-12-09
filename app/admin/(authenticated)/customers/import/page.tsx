import Link from "next/link";
import { CustomersCsvImportWizard } from "@/components/admin/customers-csv-import-wizard";

export default function CustomersImportPage() {
  return (
    <div className="max-w-4xl">
      <Link href="/admin/customers" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Kunder
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Importera kunder (CSV)</h1>
      <CustomersCsvImportWizard />
    </div>
  );
}
