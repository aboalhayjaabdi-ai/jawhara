import { getMarketingSettings } from "@/lib/admin/marketing-settings";
import { MarketingSettingsForm } from "@/components/admin/marketing-settings-form";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function AdminMarketingSettingsPage() {
  const settings = await getMarketingSettings();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Marknadsföring & analys" backHref="/admin/settings" backLabel="Tillbaka till inställningar" />

      <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        <strong>Så fungerar det:</strong> Pixel/GA4-skript och köphändelser (Purchase/purchase) är helt inaktiva tills du
        anger ett riktigt ID här, och laddas även då bara in på webbutiken efter att en besökare uttryckligen godkänt
        cookies i bannern längst ner på sidan – aldrig innan. Ingen testdata eller påhittad statistik visas någonstans;
        riktiga siffror syns först i Meta Events Manager/Google Analytics när riktiga besökare genererar riktiga
        händelser.
      </div>

      <MarketingSettingsForm initialPixelId={settings.metaPixelId ?? ""} initialGa4Id={settings.ga4MeasurementId ?? ""} hasCapiToken={!!settings.metaCapiAccessToken} />

      <div className="mt-6 adm-card p-4 sm:p-5 text-sm text-gray-600">
        <div className="mb-2 adm-card-title">Produktflöde</div>
        <p>
          Ett publikt Google Shopping/Meta-kompatibelt produktflöde med alla aktiva produkter finns alltid tillgängligt,
          oavsett ovanstående inställningar, på{" "}
          <a href="/feed/products.xml" target="_blank" rel="noreferrer" className="underline">
            /feed/products.xml
          </a>
          . Lägg till den adressen i Google Merchant Center eller Meta Commerce Manager för att importera katalogen.
        </p>
      </div>
    </div>
  );
}
