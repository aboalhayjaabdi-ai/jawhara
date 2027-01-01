import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Card, Badge, InfoRow } from "@/components/admin/ui";
import { ResendButton } from "@/components/admin/email/resend-button";
import { getMessage } from "@/lib/email/admin/queries";
import { supabaseService } from "@/lib/supabase/service-client";
import { getAutomation } from "@/lib/email/system/registry";
import { MESSAGE_STATUS_LABEL, MESSAGE_STATUS_TONE, SENT_BY_LABEL, formatDateTime } from "@/components/admin/email/labels";

export const metadata = { title: "Mejl" };

const EVENT_LABEL: Record<string, string> = {
  "email.sent": "Skickat till leverantören",
  "email.delivered": "Levererat till mottagarens server",
  "email.delivery_delayed": "Leveransen försenad",
  "email.bounced": "Studsade",
  "email.complained": "Markerat som skräppost",
  "email.opened": "Öppnat (opålitligt)",
  "email.clicked": "Länk klickad",
};

export default async function MessagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const m = await getMessage(id);
  if (!m) notFound();
  const { data: events } = await supabaseService.from("email_events").select("type, created_at").eq("message_id", id).order("created_at");
  const automation = m.automation_key ? getAutomation(m.automation_key) : null;
  const canResend = m.direction === "outbound" && !m.is_test && m.status !== "test_blocked" && !!m.html;
  return (
    <>
      <PageHeader
        backHref="/admin/email/historik"
        title={m.subject || "(inget ämne)"}
        badges={<Badge tone={MESSAGE_STATUS_TONE[m.status] ?? "neutral"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>}
        actions={canResend ? <ResendButton messageId={m.id} to={m.to_email} /> : undefined}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <div className="adm-card overflow-hidden bg-gray-100 p-2 sm:p-4">
            <iframe title="Mejlets innehåll" src={`/api/admin/email/message?id=${m.id}`} sandbox="" className="mx-auto block h-[70vh] min-h-[420px] w-full max-w-[680px] rounded bg-white" />
          </div>
        </div>
        <aside className="min-w-0 space-y-4">
          <Card title="Detaljer">
            <InfoRow label="Riktning">{m.direction === "inbound" ? "Mottaget" : "Skickat"}</InfoRow>
            <InfoRow label="Från">
              <span className="break-all">{m.from_email ?? "–"}</span>
            </InfoRow>
            <InfoRow label="Till">
              <span className="break-all">{m.to_email}</span>
            </InfoRow>
            <InfoRow label="Skapat">{formatDateTime(m.created_at)}</InfoRow>
            {m.direction === "outbound" && <InfoRow label="Skickat av">{SENT_BY_LABEL[m.sent_by] ?? m.sent_by}</InfoRow>}
            {automation && (
              <InfoRow label="Automation">
                <Link href={`/admin/email/automatiseringar/${automation.key}`} prefetch={false} className="adm-link">
                  {automation.name}
                </Link>
              </InfoRow>
            )}
            {m.order_id && (
              <InfoRow label="Order">
                <Link href={`/admin/orders/${m.order_id}`} prefetch={false} className="adm-link">
                  Öppna order
                </Link>
              </InfoRow>
            )}
            {m.conversation_id && (
              <InfoRow label="Tråd">
                <Link href={`/admin/email/inkorg/${m.conversation_id}`} prefetch={false} className="adm-link">
                  Öppna tråden
                </Link>
              </InfoRow>
            )}
            {m.is_marketing && <InfoRow label="Typ">Marknadsföring</InfoRow>}
            {m.is_test && <InfoRow label="Test">Ja</InfoRow>}
            {m.error && <p className="mt-2 break-words text-xs text-red-700">{m.error}</p>}
          </Card>
          <Card title="Händelser">
            {(events ?? []).length === 0 ? (
              <p className="text-[13px] text-gray-500">{m.direction === "inbound" ? "Mottaget." : "Inga leveranshändelser än."}</p>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {(events ?? []).map((e, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span>{EVENT_LABEL[e.type] ?? e.type}</span>
                    <span className="flex-shrink-0 text-xs text-gray-500">{formatDateTime(e.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}
