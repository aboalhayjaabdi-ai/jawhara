import { NewReviewForm } from "@/components/admin/new-review-form";
import { PageHeader } from "@/components/admin/ui";

export default function NewReviewPage() {
  return (
    <div className="adm-page-narrow">
      <PageHeader title="Ny recension" backHref="/admin/reviews" backLabel="Tillbaka till recensioner" />
      <NewReviewForm />
    </div>
  );
}
