import Link from "next/link";
import { getStoreSettings } from "@/lib/admin/store-settings";
import { StoreSettingsForm } from "@/components/admin/store-settings-form";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const settings = await getStoreSettings();

  return (
    <div className="max-w-xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="adm-page-title">Inställningar</h1>
        <div className="flex flex-wrap gap-4 text-xs">
          <Link href="/admin/settings/shipping" className="adm-link">
            Frakt
          </Link>
          <Link href="/admin/settings/payments" className="adm-link">
            Betalningar
          </Link>
          <Link href="/admin/settings/marketing" className="adm-link">
            Marknadsföring
          </Link>
          <Link href="/admin/settings/redirects" className="adm-link">
            Omdirigeringar
          </Link>
          <Link href="/admin/audit-log" className="adm-link">
            Aktivitetslogg
          </Link>
        </div>
      </div>
      <StoreSettingsForm
        initial={{
          businessName: settings.businessName,
          supportEmail: settings.supportEmail,
          supportPhone: settings.supportPhone,
          businessAddress: settings.businessAddress,
          vatRatePercent: settings.vatRatePercent,
        }}
        initialLogoUrl={settings.logoUrl}
      />
    </div>
  );
}
