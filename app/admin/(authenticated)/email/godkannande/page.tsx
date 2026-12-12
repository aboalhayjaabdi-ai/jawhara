import Link from "next/link";
import { PageHeader, Card, EmptyState, Pagination, pageHref, Banner } from "@/components/admin/ui";
import { DraftEditor } from "@/components/admin/email/draft-editor";
import { listPendingDrafts, latestInboundFor, orderLabels } from "@/lib/email/admin/queries";
import { reasonLabel } from "@/lib/email/ai/rules";
import { stripQuoted } from "@/lib/email/inbox/ingest";
import { getEmailSettings } from "@/lib/email/system/settings";
import { aiConfigured } from "@/lib/email/ai/client";
import { formatDateTime } from "@/components/admin/email/labels";
import { IconCheck } from "@/components/admin/icons";

export const metadata = { title: "Väntar på godkännande" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function ApprovalPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1);
  const [{ rows, hasMore }, settings] = await Promise.all([listPendingDrafts(page), getEmailSettings()]);
  const inbound = await latestInboundFor(rows.map((r) => r.conversation_id));
  const labels = await orderLabels(rows.map((r) => r.email_conversations?.order_id ?? null));

  return (
    <>
      <PageHeader title="Väntar på godkännande" subtitle="Svar som Claude inte skickade automatiskt. Läs, ändra och godkänn. Claudes svar skickas från Gmail vid nästa körning, och du kan också skicka utkastet direkt i Gmail. Äldst först." />
      {settings.ai.mode === "approval" && (
        <Banner tone="info" className="mb-4">
          Läget är ”Godkännande krävs”, så alla Claudes svar hamnar här. Ändra läget eller reglerna under <Link href="/admin/email/installningar#ai" className="adm-link">Inställningar → Claude-kundservice</Link>.
        </Banner>
      )}
      {rows.length === 0 ? (
        <section className="adm-card">
          <EmptyState icon={<IconCheck />} title="Inget väntar" description="Alla svar är hanterade." />
        </section>
      ) : (
        <div className="space-y-4">
          {rows.map((d) => {
            const conv = d.email_conversations;
            const msg = inbound.get(d.conversation_id);
            const orderLabel = conv?.order_id ? labels.get(conv.order_id) : null;
            return (
              <Card
                key={d.id}
                title={
                  <Link href={`/admin/email/inkorg/${d.conversation_id}`} prefetch={false} className="hover:underline">
                    {conv?.customer_name || conv?.customer_email} · {conv?.subject || "(inget ämne)"}
                  </Link>
                }
              >
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="min-w-0">
                    <div className="mb-1 flex flex-wrap gap-2 text-xs text-gray-600">
                      <span>Kundens meddelande</span>
                      {msg && <span>{formatDateTime(msg.created_at)}</span>}
                      {orderLabel && <span className="adm-badge">{orderLabel}</span>}
                    </div>
                    <p className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 text-[13px] leading-6 text-gray-900">{msg ? stripQuoted(msg.text) : "–"}</p>
                    <Link href={`/admin/email/inkorg/${d.conversation_id}`} prefetch={false} className="adm-link mt-2 inline-block text-[13px]">
                      Öppna hela tråden
                    </Link>
                  </div>
                  <div className="min-w-0">
                    <DraftEditor
                      compact
                      draft={{
                        id: d.id,
                        status: d.status,
                        category: d.category,
                        sentiment: d.sentiment,
                        confidence: d.confidence,
                        reply_text: d.reply_text ?? "",
                        internal_summary: d.internal_summary,
                        reasons: (d.approval_reasons ?? []).map((k: string) => ({ key: k, label: reasonLabel(k) })),
                        missing_info: d.missing_info ?? [],
                        identity_verified: d.identity_verified,
                        cost_usd: d.cost_usd,
                        estimated_cost_usd: d.estimated_cost_usd,
                        model: d.model,
                        customerEmail: conv?.customer_email ?? "",
                        channel: d.channel,
                        owner_action: d.owner_action,
                        rewriteAvailable: aiConfigured() && d.channel !== "gmail",

                      }}
                    />
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <Pagination prevHref={page > 1 ? pageHref("/admin/email/godkannande", sp, page - 1) : null} nextHref={hasMore ? pageHref("/admin/email/godkannande", sp, page + 1) : null} label={`Sida ${page}`} />
    </>
  );
}
