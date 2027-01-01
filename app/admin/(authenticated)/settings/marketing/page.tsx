import { getMarketingSettings } from "@/lib/admin/marketing-settings";
import { MarketingSettingsForm } from "@/components/admin/marketing-settings-form";
import { PageHeader, Banner } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function AdminMarketingSettingsPage() {
  const settings = await getMarketingSettings();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Marknadsföring & analys" backHref="/admin/settings" backLabel="Tillbaka till inställningar" />

      <Banner tone="info" className="mb-4">
        Pixel- och GA4-skript är avstängda tills du anger ett ID här, och laddas även då först efter att besökaren godkänt
        cookies. Statistiken syns i Meta Events Manager och Google Analytics.
      </Banner>

      <MarketingSettingsForm initialPixelId={settings.metaPixelId ?? ""} initialGa4Id={settings.ga4MeasurementId ?? ""} hasCapiToken={!!settings.metaCapiAccessToken} />

      <div className="mt-4 adm-card adm-card-pad text-[13px] text-gray-700">
        <h2 className="mb-2 adm-card-title">Produktflöde</h2>
        <p>
          Ett publikt Google Shopping/Meta-kompatibelt produktflöde med alla aktiva produkter finns alltid tillgängligt,
          oavsett ovanstående inställningar, på{" "}
          <a href="/feed/products.xml" target="_blank" rel="noreferrer" className="adm-link font-mono text-xs">
            /feed/products.xml
          </a>
          . Lägg till den adressen i Google Merchant Center eller Meta Commerce Manager för att importera katalogen.
        </p>
      </div>
    </div>
  );
}
