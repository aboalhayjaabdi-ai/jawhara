import Link from "next/link";
import { listShippingZonesWithRates } from "@/lib/admin/shipping-zones";
import { ShippingZonesManager } from "@/components/admin/shipping-zones-manager";
import { PageHeader, Banner } from "@/components/admin/ui";
import { IconTruck } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Frakt" };

export default async function AdminShippingSettingsPage() {
  const zones = await listShippingZonesWithRates();

  return (
    <div className="adm-page-narrow">
      <PageHeader
        title="Frakt och leverans"
        backHref="/admin/settings"
        backLabel="Tillbaka till inställningar"
        actions={
          <Link href="/admin/settings/carriers" className="adm-btn">
            <IconTruck size={16} />
            Transportörer
          </Link>
        }
      />

      <Banner tone="warning" title="Inte kopplat till kassan ännu" className="mb-4">
        Zoner och fraktalternativ sparas på riktigt, men påverkar ännu inte vad kunden betalar i kassan. Det kräver en separat,
        uttryckligen godkänd ändring av kassakoden eftersom den styr riktiga kortbetalningar.
      </Banner>

      <ShippingZonesManager zones={zones} />
    </div>
  );
}
