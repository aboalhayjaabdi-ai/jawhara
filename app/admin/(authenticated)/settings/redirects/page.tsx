import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { RedirectsList, type RedirectRow } from "@/components/admin/redirects-list";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function AdminRedirectsPage() {
  const supabase = await createAuthServerClient();
  const { data } = await supabase.from("url_redirects").select("id, source_path, destination_path, created_at").order("created_at", { ascending: false });

  const rows: RedirectRow[] = (data ?? []).map((r) => ({
    id: r.id,
    sourcePath: r.source_path,
    destinationPath: r.destination_path,
    createdAt: r.created_at,
  }));

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Omdirigeringar" backHref="/admin/settings" backLabel="Tillbaka till inställningar" subtitle="Styr trafik från en gammal webbutiks-länk till en ny. Tillämpas direkt på hela webbutiken (inte admin-sidor)." />
      <RedirectsList initial={rows} />
    </div>
  );
}
