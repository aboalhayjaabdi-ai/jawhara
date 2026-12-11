import { requireAdmin, requireFullAdmin } from "@/lib/admin/auth";
import { PageHeader, Banner } from "@/components/admin/ui";
import { applyStore3Collections, dryRunStore3Collections } from "./actions";

// TEMPORARY (with actions.ts): one-off clean-up of store3's collections ("Produktserier").
// Loading the page only reads (dry run); the button applies. Remove once it has run.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function Store3CollectionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) {
    return <div className="adm-page-narrow"><Banner tone="critical">Inte tillåtet för den här rollen.</Banner></div>;
  }

  let report: Awaited<ReturnType<typeof dryRunStore3Collections>> | null = null;
  let error: string | null = null;
  try {
    report = await dryRunStore3Collections();
  } catch (e) {
    error = (e as Error).message;
  }

  const result = sp.resultat;
  const done = result?.startsWith("klart-") ? result.split("-") : null;

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Produktserier i Shopify" backHref="/admin/settings" backLabel="Tillbaka till inställningar" />

      {done && (
        <Banner tone="success" className="mb-4" title="Klart">
          {done[1]} produktserier fick slumpade namn och {done[2]} togs bort. Shopify har nu {done[3]} produktserier.
        </Banner>
      )}
      {result === "fel" && <Banner tone="critical" className="mb-4">Något gick fel. Se listan nedan för hur det ser ut nu.</Banner>}
      {result === "stopp" && <Banner tone="warning" className="mb-4">Avbrutet, inget ändrades: en produktserie som en rabatt behöver saknas i Shopify.</Banner>}
      {sp.fel === "bekrafta" && <Banner tone="warning" className="mb-4">Kryssa i rutan för att bekräfta.</Banner>}

      <Banner tone="info" className="mb-4">
        Shopify behöver bara de produktserier som rabatter räknar med (smyckena i &quot;3 för 2&quot;). De behålls men får slumpade
        namn. Alla andra produktserier i Shopify tas bort. Sajten jawhara.se, dess kollektioner och Meta-katalogen ändras inte.
        Listan nedan är en förhandsvisning: inget ändras förrän du trycker på knappen.
      </Banner>

      {error && <Banner tone="critical" className="mb-4">Kunde inte läsa Shopify: {error}</Banner>}

      {report && (
        <>
          <div className="adm-card adm-card-pad mb-4 text-[13px] text-gray-700">
            <p>Shopify har {report.totalBefore} produktserier. {report.keep} behövs av rabatter ({report.alreadyRenamed} har redan slumpade namn).</p>
            <p className="mt-1">
              Omdirigeringar för gamla produkt- och kollektionsadresser i Shopify:{" "}
              {report.urlRedirects.count === null ? `kunde inte läsas (${report.urlRedirects.error})` : report.urlRedirects.count}
              {report.urlRedirects.samples.length > 0 && <span className="font-mono text-xs"> (t.ex. {report.urlRedirects.samples.join(", ")})</span>}
            </p>
            {report.stopped && <p className="mt-2 font-semibold text-red-700">{report.stopped} {report.notFound.join(", ")}</p>}
          </div>

          <div className="adm-card adm-card-pad mb-4 text-[13px]">
            <h2 className="mb-2 adm-card-title">Behålls, får slumpat namn ({report.rename.length})</h2>
            {report.rename.length === 0 ? <p className="text-gray-500">Inga.</p> : (
              <ul className="list-disc pl-5">{report.rename.map((c) => <li key={c.handle}>{c.title} <span className="font-mono text-xs text-gray-500">{c.handle}</span> · {c.products ?? "?"} produkter</li>)}</ul>
            )}
          </div>

          <div className="adm-card adm-card-pad mb-4 text-[13px]">
            <h2 className="mb-2 adm-card-title">Tas bort ({report.delete.length})</h2>
            {report.delete.length === 0 ? <p className="text-gray-500">Inga.</p> : (
              <ul className="list-disc pl-5">{report.delete.map((c) => <li key={c.handle}>{c.title} <span className="font-mono text-xs text-gray-500">{c.handle}</span> · {c.products ?? "?"} produkter</li>)}</ul>
            )}
          </div>

          {!report.stopped && (report.rename.length > 0 || report.delete.length > 0) && (
            <form action={applyStore3Collections} className="adm-card adm-card-pad text-[13px]">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="confirm" value="ja" /> Jag vill byta namn på och ta bort produktserierna ovan i Shopify
              </label>
              <button type="submit" className="adm-btn-primary mt-3">Kör i Shopify</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
