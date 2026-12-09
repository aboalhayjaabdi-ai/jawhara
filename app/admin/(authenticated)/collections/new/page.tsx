import Link from "next/link";
import { NewCollectionForm } from "@/components/admin/new-collection-form";

export default function NewCollectionPage() {
  return (
    <div className="max-w-xl">
      <Link href="/admin/collections" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Kollektioner
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Ny kollektion</h1>
      <NewCollectionForm />
    </div>
  );
}
