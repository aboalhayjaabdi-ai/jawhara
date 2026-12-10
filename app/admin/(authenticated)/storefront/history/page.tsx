import { listVersions } from "@/lib/admin/storefront-layout";
import { RestoreVersionButton } from "@/components/admin/restore-version-button";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

export default async function StorefrontHistoryPage() {
  const versions = await listVersions("home");

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Versionshistorik" backHref="/admin/storefront" backLabel="Tillbaka till webbutiken" subtitle="Varje publicering skapar en ny version. Att återställa en version kopierar den till utkastet – den går inte live förrän du publicerar igen." />

      <div className="overflow-hidden adm-card">
        <table className="adm-table">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left adm-card-title">
              <th className="px-4 py-3">Version</th>
              <th className="px-4 py-3">Publicerad</th>
              <th className="px-4 py-3">Anteckning</th>
              <th className="px-4 py-3">Sektioner</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.version} className="">
                <td className="px-4 py-3 font-medium text-gray-900">v{v.version}</td>
                <td className="px-4 py-3 text-gray-500">{formatDate(v.publishedAt)}</td>
                <td className="px-4 py-3 text-gray-500">{v.note ?? "—"}</td>
                <td className="px-4 py-3 text-gray-500">{v.sectionCount}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <a href={`/preview?version=${v.version}`} target="_blank" rel="noreferrer" className="text-xs text-gray-700 underline hover:text-gray-900">
                      Förhandsgranska
                    </a>
                    <RestoreVersionButton version={v.version} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {versions.length === 0 && <p className="py-12 text-center text-[13px] text-gray-500">Inga versioner publicerade ännu.</p>}
      </div>
    </div>
  );
}
