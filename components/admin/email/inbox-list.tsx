"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useSelection, SelectAllCheckbox, BulkBar } from "@/components/admin/list-controls";
import { toast } from "@/components/admin/confirm-dialog";
import { setConversationFlags, setConversationStatus } from "@/app/admin/(authenticated)/email/actions";
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL, formatWhen } from "./labels";

export type InboxRow = {
  id: string;
  customer_email: string;
  customer_name: string | null;
  subject: string;
  status: string;
  priority: string;
  is_read: boolean;
  archived_at: string | null;
  category: string | null;
  sentiment: string | null;
  awaiting_approval: boolean;
  needs_reply: boolean;
  identity_verified: boolean;
  source: string;
  message_count: number;
  last_message_at: string;
  snippet: string | null;
  orderLabel: string | null;
};

export function InboxList({ rows }: { rows: InboxRow[] }) {
  const router = useRouter();
  const sel = useSelection(rows.map((r) => r.id));
  const [pending, start] = useTransition();
  const ids = [...sel.selected];

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    start(async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "Något gick fel", { error: true });
      else {
        toast(done);
        sel.clear();
        router.refresh();
      }
    });
  }

  return (
    <>
      <section className="adm-card overflow-hidden">
        <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-2 text-[13px] text-gray-600">
          <SelectAllCheckbox all={sel.allSelected} some={sel.someSelected} onChange={sel.setAll} className="h-5 w-5 sm:h-4 sm:w-4" />
          <span>{rows.length} ärenden</span>
        </div>
        <ul className="divide-y divide-gray-100">
          {rows.map((r) => (
            <li key={r.id} className={`flex items-start gap-3 px-4 py-3 ${r.is_read ? "" : "bg-gray-50"}`}>
              <input type="checkbox" aria-label={`Välj ${r.customer_name ?? r.customer_email}`} checked={sel.selected.has(r.id)} onChange={() => sel.toggle(r.id)} className="mt-1 h-5 w-5 flex-shrink-0 sm:h-4 sm:w-4" />
              <Link href={`/admin/email/inkorg/${r.id}`} prefetch={false} className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  {!r.is_read && <span className="h-2 w-2 flex-shrink-0 rounded-full bg-gray-900" aria-label="Oläst" />}
                  <span className={`min-w-0 flex-1 truncate text-[13px] ${r.is_read ? "text-gray-800" : "font-semibold text-gray-900"}`}>{r.customer_name || r.customer_email}</span>
                  <span className="flex-shrink-0 text-xs tabular-nums text-gray-500">{formatWhen(r.last_message_at)}</span>
                </div>
                <div className={`mt-0.5 truncate text-[13px] ${r.is_read ? "text-gray-700" : "font-medium text-gray-900"}`}>
                  {r.subject || "(inget ämne)"}
                  {r.message_count > 1 && <span className="ml-1 text-xs font-normal text-gray-500">({r.message_count})</span>}
                </div>
                {r.snippet && <div className="mt-0.5 line-clamp-1 break-words text-xs text-gray-600">{r.snippet}</div>}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {r.status !== "open" && <span className="adm-badge">{STATUS_LABEL[r.status] ?? r.status}</span>}
                  {r.awaiting_approval && <span className="adm-badge adm-badge-info">AI-svar väntar</span>}
                  {(r.priority === "urgent" || r.priority === "high") && <span className={`adm-badge ${r.priority === "urgent" ? "adm-badge-critical" : "adm-badge-warning"}`}>{PRIORITY_LABEL[r.priority]}</span>}
                  {r.category && <span className="adm-badge">{CATEGORY_LABEL[r.category] ?? r.category}</span>}
                  {r.orderLabel && <span className="adm-badge">{r.orderLabel}</span>}
                  {r.source === "contact_form" && <span className="adm-badge">Kontaktformulär</span>}
                  {r.archived_at && <span className="adm-badge">Arkiverad</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <BulkBar count={ids.length} onClear={sel.clear}>
        <button type="button" disabled={pending} className="adm-btn adm-btn-sm" onClick={() => run(() => setConversationFlags(ids, { is_read: true }), "Markerade som lästa")}>
          Läst
        </button>
        <button type="button" disabled={pending} className="adm-btn adm-btn-sm" onClick={() => run(() => setConversationFlags(ids, { is_read: false }), "Markerade som olästa")}>
          Oläst
        </button>
        <button type="button" disabled={pending} className="adm-btn adm-btn-sm" onClick={() => run(async () => { for (const id of ids) { const r = await setConversationStatus(id, "closed"); if (!r.ok) return r; } return { ok: true }; }, "Avslutade")}>
          Avsluta
        </button>
        <button type="button" disabled={pending} className="adm-btn adm-btn-sm" onClick={() => run(() => setConversationFlags(ids, { archived: true }), "Arkiverade")}>
          Arkivera
        </button>
      </BulkBar>
    </>
  );
}
