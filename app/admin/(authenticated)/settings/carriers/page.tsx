import { listShippingCarriers } from "@/lib/admin/shipping-carriers";
import { ShippingCarriersManager } from "@/components/admin/shipping-carriers-manager";
import { PageHeader, Banner } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function AdminCarriersSettingsPage() {
  const carriers = await listShippingCarriers();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Transportörer" backHref="/admin/settings/shipping" backLabel="Tillbaka till frakt" subtitle="Används i leveransformuläret på ordrar så att spårningslänken fylls i automatiskt." />
      <Banner tone="info" className="mb-4">
        I spårnings-URL:en skriver du <code className="font-mono text-xs">{"{trackingNumber}"}</code> där spårningsnumret ska stå. 17TRACK-koden är transportörens nummer i
        17TRACK:s lista och behövs för automatisk spårning på &quot;Spåra din beställning&quot; – lämna tom om du inte har den.
      </Banner>
      <ShippingCarriersManager carriers={carriers} />
    </div>
  );
}
