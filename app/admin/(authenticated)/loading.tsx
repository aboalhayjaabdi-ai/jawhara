// Shown instantly on every admin navigation while the server renders the next page (all admin
// pages are dynamic), so a click always gets immediate visual feedback instead of a frozen page.
export default function AdminLoading() {
  return (
    <div className="adm-page-wide" aria-busy="true" aria-label="Laddar">
      <div className="mb-5 flex items-center justify-between">
        <div className="adm-skeleton h-7 w-40" />
        <div className="adm-skeleton h-8 w-24" />
      </div>
      <div className="adm-card overflow-hidden">
        <div className="flex gap-2 border-b border-gray-100 p-3">
          {[64, 88, 72, 96].map((w, i) => (
            <div key={i} className="adm-skeleton h-7" style={{ width: w }} />
          ))}
        </div>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-gray-100 px-4 py-3.5 last:border-0">
            <div className="adm-skeleton h-4 w-20" />
            <div className="adm-skeleton h-4 flex-1" />
            <div className="adm-skeleton hidden h-4 w-24 sm:block" />
            <div className="adm-skeleton h-5 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
