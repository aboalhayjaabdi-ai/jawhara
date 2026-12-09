import Link from "next/link";
import { ManualOrderForm } from "@/components/admin/manual-order-form";

export default function NewOrderPage() {
  return (
    <div className="max-w-2xl">
      <Link href="/admin/orders" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Ordrar
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Ny order</h1>
      <ManualOrderForm />
    </div>
  );
}
