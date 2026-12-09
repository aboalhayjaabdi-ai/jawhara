import Link from "next/link";
import { NewCustomerForm } from "@/components/admin/new-customer-form";

export default function NewCustomerPage() {
  return (
    <div className="max-w-xl">
      <Link href="/admin/customers" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Kunder
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Ny kund</h1>
      <NewCustomerForm />
    </div>
  );
}
