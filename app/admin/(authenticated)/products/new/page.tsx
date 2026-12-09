import Link from "next/link";
import { NewProductForm } from "@/components/admin/new-product-form";

export default function NewProductPage() {
  return (
    <div className="max-w-xl">
      <Link href="/admin/products" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Produkter
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Ny produkt</h1>
      <NewProductForm />
    </div>
  );
}
