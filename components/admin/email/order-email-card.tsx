import Link from "next/link";
import { supabaseService } from "@/lib/supabase/service-client";
import { listJobs, listMessages } from "@/lib/email/admin/queries";
import { getAutomation } from "@/lib/email/system/registry";
import { CASE_STATUSES } from "@/lib/email/cases";
import { normalizeEmail } from "@/lib/email/system/format";
import { Badge } from "@/components/admin/ui";
import { ResendButton } from "./resend-button";
import { JobActions } from "./job-actions";
import { CaseControls, CreateCaseForm } from "./conversation-client";
import { OrderEmailSender, type OrderTemplateOption } from "./order-email-client";
import { JOB_STATUS_LABEL, MESSAGE_STATUS_LABEL, MESSAGE_STATUS_TONE, SENT_BY_LABEL, formatDateTime } from "./labels";

/** Templates that can be sent by hand from an order: they only need the order itself. */
const ORDER_TEMPLATES: Array<{ key: string; needsMessage?: boolean; onlyIfCancelled?: boolean; onlyIfUnshipped?: boolean }> = [
  { key: "order_confirmation" },
  { key: "order_processing", onlyIfUnshipped: true },
  { key: "order_packed", onlyIfUnshipped: true },
  { key: "order_delayed", onlyIfUnshipped: true },
  { key: "order_problem", needsMessage: true },
  { key: "order_cancelled", onlyIfCancelled: true },
];

const CASE_KIND_LABEL: Record<string, string> = { return: "Retur", complaint: "Reklamation", exchange: "Byte" };

/**
 * E-mail card on the order page (full admins only): every e-mail tied to the order, scheduled
 * automation e-mails, the customer's inbox threads, returns/complaints, and manual sending.
 * Nothing here overwrites history: "Skicka igen" creates a new message next to the original.
 */
export async function OrderEmailCard({ order }: { order: { id: string; email: string | null; cancelled_at: string | null; customerName: string | null; hasShipments: boolean } }) {
  const email = order.email ? normalizeEmail(order.email) : null;
  const [{ rows: messages, hasMore }, jobs, { data: conversations }, { data: cases }] = await Promise.all([
    listMessages({ orderId: order.id, page: 1 }),
    listJobs({ orderId: order.id, limit: 20 }),
    supabaseService
      .from("email_conversations")
      .select("id, subject, status, is_read, awaiting_approval, last_message_at, order_id")
      .or(email ? `order_id.eq.${order.id},customer_email.eq."${email.replace(/["\\]/g, "")}"` : `order_id.eq.${order.id}`)
      .eq("archived", false)
      .order("last_message_at", { ascending: false })
      .limit(5),
    supabaseService.from("support_cases").select("id, kind, status, reference, reason, created_at").eq("order_id", order.id).order("created_at", { ascending: false }),
  ]);

  const upcoming = jobs.filter((j) => j.status === "pending" || j.status === "failed");
  const templates: OrderTemplateOption[] = ORDER_TEMPLATES.filter((t) => (!t.onlyIfCancelled || order.cancelled_at) && (!t.onlyIfUnshipped || !order.hasShipments) && !(order.cancelled_at && t.onlyIfUnshipped))
    .map((t) => ({ key: t.key, name: getAutomation(t.key)?.name ?? t.key, needsMessage: !!t.needsMessage }))
    .filter((t) => getAutomation(t.key)?.templateKey);
  const orderThread = (conversations ?? []).find((c) => c.order_id === order.id) ?? (conversations ?? [])[0] ?? null;

  return (
    <section className="adm-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5 md:px-5">
        <h2 className="adm-card-title">E-post</h2>
        <Link href={`/admin/email/historik?order=${order.id}`} className="adm-link text-[13px]">
          All historik
        </Link>
      </div>

      <div className="px-4 py-3 md:px-5">
        {email ? (
          <OrderEmailSender orderId={order.id} to={email} templates={templates} conversationId={orderThread?.id ?? null} />
        ) : (
          <p className="text-[13px] text-gray-500">Ordern saknar e-postadress.</p>
        )}
      </div>

      {(conversations ?? []).length > 0 && (
        <div className="border-t border-gray-100 px-4 py-3 md:px-5">
          <h3 className="mb-1.5 text-xs font-semibold text-gray-600">Kundens trådar</h3>
          <ul className="space-y-1.5">
            {(conversations ?? []).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                <Link href={`/admin/email/inkorg/${c.id}`} className={`adm-link min-w-0 truncate ${c.is_read ? "" : "font-semibold"}`}>
                  {c.subject || "(inget ämne)"}
                </Link>
                {c.awaiting_approval && <Badge tone="warning">Väntar på godkännande</Badge>}
                {c.order_id !== order.id && <span className="text-xs text-gray-500">annan order eller ingen</span>}
                <span className="ml-auto text-xs text-gray-500">{formatDateTime(c.last_message_at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {upcoming.length > 0 && (
        <div className="border-t border-gray-100 px-4 py-3 md:px-5">
          <h3 className="mb-1.5 text-xs font-semibold text-gray-600">Schemalagda och misslyckade</h3>
          <ul className="space-y-2">
            {upcoming.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                <span className="text-gray-900">{getAutomation(j.automation_key)?.name ?? j.automation_key}</span>
                <Badge tone={j.status === "failed" ? "critical" : "info"}>{JOB_STATUS_LABEL[j.status] ?? j.status}</Badge>
                <span className="text-xs text-gray-500">{j.status === "pending" ? formatDateTime(j.send_after) : j.last_error}</span>
                <JobActions jobId={j.id} status={j.status} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="border-t border-gray-100 px-4 py-3 md:px-5">
        <h3 className="mb-1.5 text-xs font-semibold text-gray-600">Skickade och mottagna mejl</h3>
        {messages.length === 0 ? (
          <p className="text-[13px] text-gray-500">Inga mejl loggade för ordern ännu. Mejl som skickades innan e-postsystemet infördes syns inte här.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {messages.map((m) => (
              <li key={m.id} className="py-2 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                  <Link href={`/admin/email/historik/${m.id}`} className="adm-link min-w-0 max-w-full truncate font-medium">
                    {m.subject || "(inget ämne)"}
                  </Link>
                  <Badge tone={MESSAGE_STATUS_TONE[m.status] ?? "neutral"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>
                  {m.is_test && <Badge tone="warning">Test</Badge>}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                  <span>{m.direction === "inbound" ? `Från ${m.from_email ?? "kund"}` : `Till ${m.to_email}`}</span>
                  <span>· {SENT_BY_LABEL[m.sent_by] ?? m.sent_by}</span>
                  <span>· {formatDateTime(m.sent_at ?? m.created_at)}</span>
                  {m.opened_at && <span>· öppnat</span>}
                </div>
                {m.direction === "outbound" && !m.is_test && m.status !== "test_blocked" && (
                  <div className="mt-1.5">
                    <ResendButton messageId={m.id} to={m.to_email} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {hasMore && (
          <Link href={`/admin/email/historik?order=${order.id}`} className="adm-link mt-2 inline-block text-[13px]">
            Visa fler
          </Link>
        )}
      </div>

      <div className="border-t border-gray-100 px-4 py-3 md:px-5">
        <h3 className="mb-1.5 text-xs font-semibold text-gray-600">Returer och reklamationer</h3>
        {(cases ?? []).length > 0 && (
          <ul className="mb-3 space-y-3">
            {(cases ?? []).map((c) => (
              <li key={c.id} className="space-y-1.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-gray-900">
                    {CASE_KIND_LABEL[c.kind] ?? c.kind} {c.reference}
                  </span>
                  <Badge tone={c.status === "closed" || c.status === "rejected" ? "neutral" : "info"}>{CASE_STATUSES[c.status] ?? c.status}</Badge>
                  <span className="text-xs text-gray-500">{formatDateTime(c.created_at)}</span>
                </div>
                {c.reason && <p className="text-xs text-gray-600">{c.reason}</p>}
                <CaseControls caseId={c.id} status={c.status} statuses={CASE_STATUSES} />
              </li>
            ))}
          </ul>
        )}
        {email ? <CreateCaseForm conversationId={orderThread?.order_id === order.id ? orderThread.id : null} orderId={order.id} customerEmail={email} customerName={order.customerName} /> : null}
      </div>
    </section>
  );
}
