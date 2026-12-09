import Link from "next/link";
import { NewDiscountForm } from "@/components/admin/new-discount-form";

export default function NewDiscountPage() {
  return (
    <div className="max-w-xl">
      <Link href="/admin/discounts" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Rabatter
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Ny rabatt</h1>
      <NewDiscountForm />
    </div>
  );
}
