import Link from "next/link";
import { NewReviewForm } from "@/components/admin/new-review-form";

export default function NewReviewPage() {
  return (
    <div className="max-w-xl">
      <Link href="/admin/reviews" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Recensioner
      </Link>
      <h1 className="mt-1 mb-5 adm-page-title">Ny recension</h1>
      <NewReviewForm />
    </div>
  );
}
