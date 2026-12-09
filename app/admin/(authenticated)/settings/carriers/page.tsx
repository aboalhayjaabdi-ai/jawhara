import Link from "next/link";
import { listShippingCarriers } from "@/lib/admin/shipping-carriers";
import { ShippingCarriersManager } from "@/components/admin/shipping-carriers-manager";

export const dynamic = "force-dynamic";

export default async function AdminCarriersSettingsPage() {
  const carriers = await listShippingCarriers();

  return (
    <div className="max-w-3xl">
      <Link href="/admin/settings/shipping" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-500 hover:text-gray-900">
        ← Frakt
      </Link>
      <h1 className="mt-1 mb-1 adm-page-title">Transportörer</h1>
      <p className="mb-6 text-xs text-gray-500">
        Sparade transportörer med spårnings-URL-mall (använd <code>{"{trackingNumber}"}</code> där spårningsnumret ska sättas
        in). Används som val i leveransformuläret på ordrar, så att en spårningslänk fylls i automatiskt. 17TRACK-koden är
        transportörens numeriska kod i 17TRACK:s egna lista, krävs för att aktivera automatisk spårning på
        "Spåra din beställning" -- lämna tom tills du har ett 17TRACK-konto och vet koden.
      </p>
      <ShippingCarriersManager carriers={carriers} />
    </div>
  );
}
