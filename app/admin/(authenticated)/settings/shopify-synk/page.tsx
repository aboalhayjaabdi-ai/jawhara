import { requireAdmin, requireFullAdmin } from "@/lib/admin/auth";
import { PageHeader, Banner } from "@/components/admin/ui";
import { BAG_MIN_WEIGHT_KG, BAG_WEIGHT_KG } from "@/lib/shopify/store3-bag-profile";
import { applyBagDeliveryProfile, applyStore3ProductSync, previewBagDeliveryProfile, previewStore3ProductSync } from "./actions";

// Creates the site's new active products in store3 (no images, random handles, nothing that
// points at the site; see lib/shopify/store3-product-sync.ts). Use it after adding new products.
// Loading the page only reads; the button creates the products.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function Store3ProductSyncPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) {
    return <div className="adm-page-narrow"><Banner tone="critical">Inte tillåtet för den här rollen.</Banner></div>;
  }

  let report: Awaited<ReturnType<typeof previewStore3ProductSync>> | null = null;
  let error: string | null = null;
  try {
    report = await previewStore3ProductSync();
  } catch (e) {
    error = (e as Error).message;
  }

  const bags = await previewBagDeliveryProfile();
  const bagsDone = sp.vaskor?.startsWith("klart-") ? sp.vaskor.slice(6) : null;

  const done = sp.resultat?.startsWith("klart-") ? sp.resultat.split("-") : null;

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Synka nya produkter till Shopify" backHref="/admin/settings" backLabel="Tillbaka till inställningar" />

      {done && (
        <Banner tone={done[2] === "0" ? "success" : "warning"} className="mb-4" title="Klart">
          {done[1]} produkter skapades i Shopify. {done[2] !== "0" && `${done[2]} misslyckades. `}
          {done[3] !== "0" && `${done[3]} återstår: tryck på knappen igen.`}
        </Banner>
      )}
      {sp.resultat === "fel" && <Banner tone="critical" className="mb-4">Något gick fel. Listan nedan visar vad som fortfarande saknas.</Banner>}

      <Banner tone="info" className="mb-4">
        Produkterna nedan finns på sajten men inte i Shopify, så de går inte att köpa. Knappen skapar dem i Shopify utan bild,
        beskrivning och taggar och med slumpmässiga handles (som övriga produkter där), så inget i Shopify pekar på sajten.
        Sedan kopplas de till sajten. Sajten ändras inte i övrigt. Använd knappen när du har lagt till nya produkter.
      </Banner>

      {error && <Banner tone="critical" className="mb-4">Kunde inte läsa: {error}</Banner>}

      {report && (
        <>
          {report.candidates.length > 0 && (
            <form action={applyStore3ProductSync} className="adm-card adm-card-pad mb-4 text-[13px]">
              <p>{report.candidates.length} produkter saknas i Shopify.</p>
              <button type="submit" className="adm-btn-primary mt-3">Synka till Shopify</button>
              <p className="mt-2 text-xs text-gray-500">Det tar några minuter. Stäng inte sidan.</p>
            </form>
          )}
          {report.candidates.length === 0 && <Banner tone="success" className="mb-4">Alla aktiva produkter finns i Shopify.</Banner>}

          {report.skipped.length > 0 && (
            <div className="adm-card adm-card-pad mb-4 text-[13px]">
              <h2 className="mb-2 adm-card-title">Hoppas över ({report.skipped.length})</h2>
              <ul className="list-disc pl-5">{report.skipped.map((s) => <li key={s.handle}>{s.handle}: {s.reason}</li>)}</ul>
            </div>
          )}

          {report.candidates.length > 0 && (
            <div className="adm-card adm-card-pad mb-4 text-[13px]">
              <h2 className="mb-2 adm-card-title">Saknas i Shopify ({report.candidates.length})</h2>
              <ul className="list-disc pl-5">{report.candidates.map((c) => <li key={c.handle}>{c.title} · {c.price} kr</li>)}</ul>
            </div>
          )}
        </>
      )}

      <div className="adm-card adm-card-pad mb-4 text-[13px]">
        <h2 className="mb-2 adm-card-title">Väskornas leveranstid i Shopify</h2>
        {bagsDone && <Banner tone="success" className="mb-3">{bagsDone} varianter fick vikten {BAG_WEIGHT_KG} kg.</Banner>}
        {sp.vaskor === "fel" && <Banner tone="critical" className="mb-3">Det gick inte att ändra väskornas vikt. Se felet nedan.</Banner>}
        {bags.error ? (
          <p className="text-red-700">Kunde inte läsa: {bags.error}</p>
        ) : (
          <>
            <p>
              Väskorna får den längre leveranstiden i kassan genom vikten: fraktsättet för {BAG_MIN_WEIGHT_KG} kg och uppåt
              (Markets → Sverige i Shopify). {bags.ok} av {bags.bags - bags.notInShopify} väskor väger minst {BAG_MIN_WEIGHT_KG} kg.
              Nya väskor får vikten {BAG_WEIGHT_KG} kg automatiskt när de synkas och varje timme.
            </p>
            {bags.wrong.length > 0 ? (
              <form action={applyBagDeliveryProfile} className="mt-3">
                <p className="mb-2">{bags.wrong.length} väskor väger för lite:</p>
                <ul className="mb-3 list-disc pl-5">{bags.wrong.map((w) => <li key={w.variantIds[0]}>{w.title} · {w.weights}</li>)}</ul>
                <button type="submit" className="adm-btn-primary">Sätt {BAG_WEIGHT_KG} kg på väskorna</button>
              </form>
            ) : (
              <p className="mt-2 text-green-700">Alla väskor har rätt vikt.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
