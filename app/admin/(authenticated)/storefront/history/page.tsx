import { listVersions } from "@/lib/admin/storefront-layout";
import { RestoreVersionButton } from "@/components/admin/restore-version-button";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Versionshistorik" };

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

export default async function StorefrontHistoryPage() {
  const versions = await listVersions("home");

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Versionshistorik" backHref="/admin/storefront" backLabel="Tillbaka till webbutiken" subtitle="Varje publicering sparas som en version. Att återställa kopierar versionen till utkastet – den går live först när du publicerar." />

      <section className="adm-card overflow-hidden">
        {versions.length === 0 ? (
          <p className="py-12 text-center text-[13px] text-gray-500">Inga versioner publicerade ännu.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {versions.map((v, idx) => (
              <li key={v.version} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold text-gray-900">Version {v.version}</span>
                    {idx === 0 && <span className="adm-badge adm-badge-success">Senast publicerad</span>}
                  </div>
                  <div className="mt-0.5 text-xs text-gray-500">
                    {formatDate(v.publishedAt)} · {v.sectionCount} sektioner
                  </div>
                  {v.note && <div className="mt-0.5 break-words text-xs text-gray-700">{v.note}</div>}
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                  <a href={`/preview?version=${v.version}`} target="_blank" rel="noreferrer" className="adm-btn adm-btn-sm">
                    Förhandsgranska
                  </a>
                  <RestoreVersionButton version={v.version} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
