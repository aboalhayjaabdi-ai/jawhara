import { listShippingCarriers } from "@/lib/admin/shipping-carriers";
import { ShippingCarriersManager } from "@/components/admin/shipping-carriers-manager";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function AdminCarriersSettingsPage() {
  const carriers = await listShippingCarriers();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Transportörer" backHref="/admin/settings/shipping" backLabel="Tillbaka till frakt" subtitle={<>Sparade transportörer med spårnings-URL-mall (använd <code>{"{trackingNumber}"}</code> där spårningsnumret ska sättas in). Används som val i leveransformuläret på ordrar, så att en spårningslänk fylls i automatiskt. 17TRACK-koden är transportörens numeriska kod i 17TRACK:s egna lista, krävs för att aktivera automatisk spårning på "Spåra din beställning" – lämna tom tills du har ett 17TRACK-konto och vet koden.</>} />
      <ShippingCarriersManager carriers={carriers} />
    </div>
  );
}
