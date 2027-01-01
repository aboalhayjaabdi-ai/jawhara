import Link from "next/link";
import { listAuditLog, parseAuditLogFilters, AUDIT_LOG_PAGE_SIZE } from "@/lib/admin/audit-log";
import { AUDIT_ENTITY_LABELS, auditActionLabel, auditEntityHref } from "@/lib/admin/audit-labels";
import { AuditLogFilterBar } from "@/components/admin/audit-log-filter-bar";
import { PageHeader, Pagination, pageHref } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aktivitetslogg" };

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default async function AdminAuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filters = parseAuditLogFilters(sp);
  const page = Math.max(1, Number((Array.isArray(sp.page) ? sp.page[0] : sp.page) || "1") || 1);

  const { rows, total } = await listAuditLog(filters, page);
  const hasNextPage = page * AUDIT_LOG_PAGE_SIZE < total;
  const offset = (page - 1) * AUDIT_LOG_PAGE_SIZE;
  const rangeLabel = total > 0 ? `${offset + 1}–${offset + rows.length} av ${total.toLocaleString("sv-SE")}` : null;
  const filtered = !!(filters.q || filters.entityType || filters.from || filters.to);

  return (
    <div className="adm-page">
      <PageHeader title="Aktivitetslogg" backHref="/admin/settings" backLabel="Tillbaka till inställningar" subtitle="Alla ändringar som gjorts i admin, med vem och när." />

      <section className="adm-card overflow-hidden">
        <AuditLogFilterBar />
        {rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-[13px] text-gray-500">{filtered ? "Inga händelser matchar filtren." : "Inga händelser ännu."}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((r) => {
              const { module, label } = auditActionLabel(r.action);
              const href = auditEntityHref(r.entityType, r.entityId);
              const entity = r.entityType ? (AUDIT_ENTITY_LABELS[r.entityType] ?? r.entityType) : null;
              const details = r.detail ? Object.entries(r.detail) : [];
              return (
                <li key={r.id} className="px-4 py-2.5">
                  <div className="flex flex-col gap-1 md:flex-row md:items-start md:gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[13px] font-medium text-gray-900">{label}</span>
                        {module && <span className="adm-badge">{module}</span>}
                        <code className="text-[11px] text-gray-400">{r.action}</code>
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-gray-500">
                        <span className="break-all">{r.actorEmail ?? "System"}</span>
                        {entity && (
                          <>
                            <span aria-hidden="true">·</span>
                            {href ? (
                              <Link href={href} prefetch={false} className="adm-link">
                                {entity} {r.entityId?.slice(0, 8)}
                              </Link>
                            ) : (
                              <span>
                                {entity}
                                {r.entityId ? ` ${r.entityId.slice(0, 8)}` : ""}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      {details.length > 0 && (
                        <details className="group mt-1">
                          <summary className="cursor-pointer select-none text-xs text-gray-500 hover:text-gray-900">Detaljer</summary>
                          <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-md bg-gray-50 px-2.5 py-1.5 text-xs">
                            {details.map(([k, v]) => (
                              <div key={k} className="contents">
                                <dt className="text-gray-500">{k}</dt>
                                <dd className="break-all font-mono text-gray-800">{formatValue(v)}</dd>
                              </div>
                            ))}
                          </dl>
                        </details>
                      )}
                    </div>
                    <time dateTime={r.createdAt} className="flex-shrink-0 text-xs tabular-nums text-gray-500 md:pt-0.5">
                      {formatDate(r.createdAt)}
                    </time>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <Pagination prevHref={page > 1 ? pageHref("/admin/audit-log", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/audit-log", sp, page + 1) : null} label={rangeLabel} />
    </div>
  );
}
