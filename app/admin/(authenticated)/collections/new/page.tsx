import { NewCollectionForm } from "@/components/admin/new-collection-form";
import { PageHeader } from "@/components/admin/ui";

export default function NewCollectionPage() {
  return (
    <div className="adm-page-narrow">
      <PageHeader title="Ny kollektion" backHref="/admin/collections" backLabel="Tillbaka till kollektioner" />
      <NewCollectionForm />
    </div>
  );
}
