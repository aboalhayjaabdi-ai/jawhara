import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Card, Badge, InfoRow } from "@/components/admin/ui";
import { getConversationDetail } from "@/lib/email/admin/queries";
import { supabaseService } from "@/lib/supabase/service-client";
import { loadOrderContext, displayOrderNumber } from "@/lib/email/system/order-context";
import { stripQuoted } from "@/lib/email/inbox/ingest";
import { CASE_STATUSES } from "@/lib/email/cases";
import { reasonLabel } from "@/lib/email/ai/rules";
import { aiConfigured } from "@/lib/email/ai/client";
import { formatSek } from "@/lib/email/system/format";
import { DraftEditor } from "@/components/admin/email/draft-editor";
import { ConversationActions, ReplyComposer, NotesPanel, LinkOrderForm, CreateCaseForm, CaseControls } from "@/components/admin/email/conversation-client";
import { CATEGORY_LABEL, STATUS_LABEL, PRIORITY_LABEL, MESSAGE_STATUS_LABEL, MESSAGE_STATUS_TONE, SENT_BY_LABEL, formatDateTime } from "@/components/admin/email/labels";

export const metadata = { title: "Ärende" };

function MessageText({ text }: { text: string }) {
  const fresh = stripQuoted(text);
  const quoted = text.length > fresh.length + 20 ? text.slice(fresh.length).trim() : "";
  return (
    <div className="text-[14px] leading-6 text-gray-900">
      <p className="whitespace-pre-wrap break-words">{fresh || text}</p>
      {quoted && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-gray-500">Visa citerad text</summary>
          <p className="mt-1 whitespace-pre-wrap break-words border-l-2 border-gray-200 pl-3 text-[13px] text-gray-600">{quoted}</p>
        </details>
      )}
    </div>
  );
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const detail = await getConversationDetail(id);
  if (!detail) notFound();
  const { conv, messages, notes, drafts, cases, earlier } = detail;
  if (!conv.is_read) await supabaseService.from("email_conversations").update({ is_read: true }).eq("id", id);
  const order = conv.order_id ? await loadOrderContext(conv.order_id) : null;
  const pendingDraft = drafts.find((d: any) => ["pending_approval", "manual_only", "failed", "approved"].includes(d.status));
  const history = drafts.filter((d: any) => d !== pendingDraft);

  return (
    <>
      <PageHeader
        backHref="/admin/email/inkorg"
        backLabel="Till inkorgen"
        title={conv.subject || "(inget ämne)"}
        badges={
          <>
            <Badge tone={conv.status === "closed" ? "neutral" : conv.status === "pending" ? "info" : "warning"}>{STATUS_LABEL[conv.status]}</Badge>
            {conv.priority !== "normal" && <Badge tone={conv.priority === "urgent" ? "critical" : conv.priority === "high" ? "warning" : "neutral"}>{PRIORITY_LABEL[conv.priority]}</Badge>}
            {conv.category && <Badge>{CATEGORY_LABEL[conv.category] ?? conv.category}</Badge>}
            {conv.archived_at && <Badge>Arkiverad</Badge>}
          </>
        }
        subtitle={`${conv.customer_name ? `${conv.customer_name} · ` : ""}${conv.customer_email}`}
      />
      <div className="mb-4">
        <ConversationActions id={conv.id} status={conv.status} priority={conv.priority} isRead archived={!!conv.archived_at} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          {pendingDraft && (
            <Card title={pendingDraft.status === "manual_only" ? "AI-förslag (manuellt läge)" : pendingDraft.status === "failed" ? (pendingDraft.channel === "gmail" ? "Claudes svar kunde inte skickas" : "AI-utkastet misslyckades") : pendingDraft.status === "approved" ? "Godkänt svar, skickas av Claude" : pendingDraft.channel === "gmail" ? "Claudes svar väntar på dig" : "AI-svar väntar på godkännande"}>
              <DraftEditor
                draft={{
                  id: pendingDraft.id,
                  status: pendingDraft.status,
                  category: pendingDraft.category,
                  sentiment: pendingDraft.sentiment,
                  confidence: pendingDraft.confidence,
                  reply_text: pendingDraft.reply_text ?? "",
                  internal_summary: pendingDraft.internal_summary,
                  reasons: (pendingDraft.approval_reasons ?? []).map((k: string) => ({ key: k, label: reasonLabel(k) })),
                  missing_info: pendingDraft.missing_info ?? [],
                  identity_verified: pendingDraft.identity_verified,
                  cost_usd: pendingDraft.cost_usd,
                  estimated_cost_usd: pendingDraft.estimated_cost_usd,
                  model: pendingDraft.model,
                  customerEmail: conv.customer_email,
                  channel: pendingDraft.channel,
                  owner_action: pendingDraft.owner_action,
                  rewriteAvailable: aiConfigured() && pendingDraft.channel !== "gmail",

                }}
              />
            </Card>
          )}

          <section className="adm-card overflow-hidden" aria-label="Tråd">
            <ol className="divide-y divide-gray-100">
              {messages.map((m) => {
                const inbound = m.direction === "inbound";
                const human = !inbound && (m.template_key === "support_reply" || m.sent_by === "manual" || m.sent_by === "ai");
                return (
                  <li key={m.id} className={`px-4 py-4 md:px-5 ${inbound ? "" : "bg-gray-50"}`}>
                    <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600">
                      <span className="font-semibold text-gray-900">{inbound ? m.from_name || m.from_email : human ? `Jawhara${m.sent_by === "ai" ? " (AI)" : ""}` : "Automatiskt mejl"}</span>
                      <span>{formatDateTime(m.created_at)}</span>
                      {!inbound && <Badge tone={MESSAGE_STATUS_TONE[m.status] ?? "neutral"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>}
                      {!inbound && m.sent_by && !human && <span>{SENT_BY_LABEL[m.sent_by] ?? m.sent_by}</span>}
                      {m.is_auto_reply && inbound && <Badge>Autosvar</Badge>}
                      <Link href={`/admin/email/historik/${m.id}`} prefetch={false} className="adm-link ml-auto">
                        Detaljer
                      </Link>
                    </div>
                    {human || inbound ? <MessageText text={m.text_body ?? ""} /> : <p className="text-[13px] text-gray-800">{m.subject}</p>}
                    {m.attachments?.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-2">
                        {m.attachments.map((a, i) => (
                          <li key={i}>
                            {a.path && !a.blocked ? (
                              <a href={`/api/admin/email/attachment?m=${m.id}&i=${i}`} className="adm-btn adm-btn-sm max-w-[16rem]">
                                <span className="truncate">{a.filename}</span>
                                {a.size ? <span className="text-gray-500">{Math.max(1, Math.round(a.size / 1024))} kB</span> : null}
                              </a>
                            ) : (
                              <span className="adm-badge adm-badge-warning max-w-[16rem]" title={typeof a.blocked === "string" ? a.blocked : undefined}>
                                <span className="truncate">{a.filename}: {typeof a.blocked === "string" ? a.blocked : "blockerad"}</span>
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {m.error && <p className="mt-2 text-xs text-red-700">{m.error}</p>}
                  </li>
                );
              })}
            </ol>
          </section>

          <Card>
            <ReplyComposer conversationId={conv.id} customerEmail={conv.customer_email} hasPendingDraft={!!pendingDraft} aiAvailable={aiConfigured()} />
          </Card>

          {history.length > 0 && (
            <details className="adm-card px-4 py-3 md:px-5">
              <summary className="cursor-pointer text-[13px] font-semibold text-gray-900">Tidigare AI-utkast ({history.length})</summary>
              <ul className="mt-3 space-y-3">
                {history.map((d: any) => (
                  <li key={d.id} className="rounded-lg border border-gray-200 p-3 text-[13px]">
                    <div className="mb-1 flex flex-wrap gap-2 text-xs text-gray-600">
                      <span>{formatDateTime(d.created_at)}</span>
                      <Badge>{{ sent: "Godkänt och skickat", auto_sent: "Skickat automatiskt", rejected: "Avvisat", superseded: "Ersatt", sending: "Skickas" }[d.status as string] ?? d.status}</Badge>
                      {d.channel === "gmail" && <Badge tone="info">Claude via Gmail</Badge>}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-gray-800">{d.final_text || d.reply_text}</p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <aside className="min-w-0 space-y-4">
          <Card title="Kund">
            <InfoRow label="E-post">
              <span className="break-all">{conv.customer_email}</span>
            </InfoRow>
            {conv.customer_name && <InfoRow label="Namn">{conv.customer_name}</InfoRow>}
            <InfoRow label="Identitet">{conv.identity_verified ? <Badge tone="success">Verifierad</Badge> : <Badge tone="warning">Ej verifierad</Badge>}</InfoRow>
            <InfoRow label="Källa">{conv.source === "contact_form" ? "Kontaktformulär" : conv.source === "outbound" ? "Startat av oss" : "E-post"}</InfoRow>
            {conv.customer_id && (
              <Link href={`/admin/customers/${conv.customer_id}`} prefetch={false} className="adm-link mt-2 inline-block text-[13px]">
                Öppna kunden
              </Link>
            )}
          </Card>

          <Card title="Order">
            {order ? (
              <div className="space-y-2 text-[13px]">
                <Link href={`/admin/orders/${order.id}`} prefetch={false} className="adm-link font-semibold">
                  {displayOrderNumber(order.orderNumber)}
                </Link>
                <InfoRow label="Lagd">{formatDateTime(order.createdAt)}</InfoRow>
                <InfoRow label="Summa">{formatSek(order.total)}</InfoRow>
                <InfoRow label="Betalning">{order.financialStatus ?? "–"}</InfoRow>
                <InfoRow label="Leverans">{order.cancelledAt ? "Avbruten" : order.fulfillmentStatus ?? "Ej skickad"}</InfoRow>
                <ul className="mt-2 space-y-1 border-t border-gray-100 pt-2">
                  {order.itemRows.map((it) => (
                    <li key={it.id} className="flex justify-between gap-2 text-xs">
                      <span className="min-w-0 break-words">
                        {it.quantity} × {it.title}
                      </span>
                      <span className="flex-shrink-0 text-gray-500">{it.fulfilled >= it.quantity ? "Skickad" : it.fulfilled > 0 ? `${it.fulfilled}/${it.quantity}` : "Ej skickad"}</span>
                    </li>
                  ))}
                </ul>
                {order.shipments.map((s) => (
                  <div key={s.id} className="rounded-lg bg-gray-50 px-2.5 py-2 text-xs">
                    <div className="font-mono">{s.trackingNumber ?? "Utan spårning"}</div>
                    <div className="text-gray-600">
                      {s.carrier ?? ""} {s.deliveredAt ? `· Levererad ${formatDateTime(s.deliveredAt)}` : s.carrierStatus ? `· ${s.carrierStatus}` : ""}
                    </div>
                    {s.lastEventText && <div className="mt-0.5 text-gray-600">{s.lastEventText}</div>}
                  </div>
                ))}
                {order.refunds.length > 0 && <p className="text-xs text-gray-600">Återbetalt: {formatSek(order.refunds.reduce((s, r) => s + r.amount, 0))}</p>}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[13px] text-gray-600">Ingen order kopplad.</p>
                <LinkOrderForm conversationId={conv.id} />
              </div>
            )}
          </Card>

          <Card title="Returer och reklamationer">
            <div className="space-y-4">
              {cases.map((c: any) => (
                <div key={c.id} className="space-y-2 border-b border-gray-100 pb-3 last:border-0">
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="font-semibold">{c.reference}</span>
                    <Badge>{c.kind === "return" ? "Retur" : c.kind === "complaint" ? "Reklamation" : "Byte"}</Badge>
                    <Badge tone="info">{CASE_STATUSES[c.status] ?? c.status}</Badge>
                  </div>
                  {c.reason && <p className="text-xs text-gray-600">{c.reason}</p>}
                  <CaseControls caseId={c.id} status={c.status} statuses={CASE_STATUSES} />
                </div>
              ))}
              <CreateCaseForm conversationId={conv.id} orderId={conv.order_id} customerEmail={conv.customer_email} customerName={conv.customer_name} />
            </div>
          </Card>

          <Card title="Interna anteckningar">
            <NotesPanel conversationId={conv.id} notes={notes as any} />
          </Card>

          {earlier.length > 0 && (
            <Card title="Kundens andra ärenden">
              <ul className="space-y-1.5 text-[13px]">
                {earlier.map((e: any) => (
                  <li key={e.id}>
                    <Link href={`/admin/email/inkorg/${e.id}`} prefetch={false} className="adm-link">
                      {e.subject || "(inget ämne)"}
                    </Link>
                    <span className="ml-1 text-xs text-gray-500">{formatDateTime(e.last_message_at)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
