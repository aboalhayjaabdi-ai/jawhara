import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Card, Badge, InfoRow, Banner } from "@/components/admin/ui";
import { AutomationToggle, AutomationSettingsForm, TestSendForm } from "@/components/admin/email/automation-client";
import { JobActions } from "@/components/admin/email/job-actions";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { describeDelay, AUTOMATION_CATEGORIES } from "@/lib/email/system/registry";
import { automationStats, listJobs, listMessages } from "@/lib/email/admin/queries";
import { AUTOMATION_CONFIG_FIELDS } from "@/lib/email/admin/automation-config";
import { getEmailSettings } from "@/lib/email/system/settings";
import { getTemplateDef } from "@/lib/email/system/catalog";
import { supabaseService } from "@/lib/supabase/service-client";
import { JOB_STATUS_LABEL, MESSAGE_STATUS_LABEL, MESSAGE_STATUS_TONE, formatDateTime } from "@/components/admin/email/labels";

export const metadata = { title: "Automation" };

export default async function AutomationPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const state = await getAutomationState(key, { fresh: true });
  if (!state) notFound();
  const def = state.def;
  const now = new Date();
  const [stats30, statsAll, jobs, messages, settings, { data: review }] = await Promise.all([
    automationStats(new Date(now.getTime() - 30 * 86_400_000), now),
    automationStats(new Date("2020-01-01"), now),
    listJobs({ automation: key, limit: 20 }),
    listMessages({ automation: key, page: 1 }),
    getEmailSettings({ fresh: true }),
    supabaseService.from("store_settings").select("value").eq("key", "review_request_emails_enabled").maybeSingle(),
  ]);
  const enabled = key === "review_request" ? state.enabled && review?.value === true : state.enabled;
  const s30 = stats30.get(key);
  const sAll = statsAll.get(key);
  const template = def.templateKey ? getTemplateDef(def.templateKey) : null;
  const fields = AUTOMATION_CONFIG_FIELDS[key] ?? [];

  return (
    <>
      <PageHeader
        backHref="/admin/email/automatiseringar"
        title={def.name}
        badges={
          <>
            <Badge tone={enabled ? "success" : "neutral"}>{enabled ? "På" : "Av"}</Badge>
            {def.isMarketing && <Badge tone="info">Marknadsföring</Badge>}
          </>
        }
        subtitle={AUTOMATION_CATEGORIES[def.category]}
        actions={def.handledBy !== "manual" ? <AutomationToggle automationKey={key} name={def.name} initial={enabled} isMarketing={def.isMarketing} /> : undefined}
      />
      {def.handledBy === "shopify" && (
        <Banner tone="info" className="mb-4">
          Shopify skickar det här mejlet i dag. Jawharas version är avstängd så att kunden inte får två. Vill du byta: stäng av mejlet i Shopify, bekräfta det nedan och aktivera sedan.
        </Banner>
      )}
      {def.handledBy === "existing" && (
        <Banner tone="info" className="mb-4">
          Det här mejlet fanns innan e-postsystemet och skickas av sitt befintliga flöde. Det loggas nu här, följer den globala pausen och kan stängas av, men påverkas inte av testläget.
        </Banner>
      )}
      {def.note && <Banner tone="info" className="mb-4">{def.note}</Banner>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <Card title="Så fungerar den">
            <p className="text-[13px] text-gray-800">{def.description}</p>
            <div className="mt-3 space-y-1">
              <InfoRow label="Utlöses av">{def.trigger}</InfoRow>
              <InfoRow label="Fördröjning">{def.defaultDelayMinutes === null ? "Direkt" : describeDelay(def, state.delayMinutes, state.customDelay)}</InfoRow>
              <InfoRow label="Typ">{def.isMarketing ? "Marknadsföring (kräver samtycke)" : "Transaktionellt"}</InfoRow>
            </div>
            {def.conditions.length > 0 && (
              <>
                <h3 className="mt-4 text-xs font-semibold text-gray-900">Villkor (kontrolleras igen precis före utskick)</h3>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px] text-gray-700">
                  {def.conditions.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          <Card title="Inställningar">
            <AutomationSettingsForm automationKey={key} delayEditable={def.delayEditable} statsDriven={def.statsDriven ?? null} delayMinutes={def.statsDriven && !state.customDelay ? null : state.delayMinutes} delayUnit={def.delayUnit ?? "minutes"} fields={fields} config={state.config} />
          </Card>

          <Card title="Kö och historik" padded={false}>
            {jobs.length === 0 && messages.rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-gray-500">Inget har skickats eller schemalagts än.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {jobs.map((j: any) => (
                  <li key={j.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[13px]">
                    <Badge tone={j.status === "failed" ? "critical" : j.status === "sent" ? "success" : j.status === "pending" ? "info" : "neutral"}>{JOB_STATUS_LABEL[j.status] ?? j.status}</Badge>
                    <span className="min-w-0 break-all text-gray-800">{j.to_email ?? "–"}</span>
                    <span className="text-xs text-gray-500">{j.status === "pending" ? `skickas ${formatDateTime(j.send_after)}` : formatDateTime(j.processed_at ?? j.created_at)}</span>
                    {(j.skip_reason || j.last_error) && <span className="w-full text-xs text-gray-600">{j.skip_reason ?? j.last_error}</span>}
                    {j.order_id && (
                      <Link href={`/admin/orders/${j.order_id}`} prefetch={false} className="adm-link text-xs">
                        Order
                      </Link>
                    )}
                    <JobActions jobId={j.id} status={j.status} />
                  </li>
                ))}
              </ul>
            )}
            {messages.rows.length > 0 && (
              <div className="border-t border-gray-100 px-4 py-2.5">
                <Link href={`/admin/email/historik?automation=${key}`} prefetch={false} className="adm-link text-[13px]">
                  Visa alla skickade mejl ({messages.rows.length}{messages.hasMore ? "+" : ""})
                </Link>
              </div>
            )}
          </Card>
        </div>

        <aside className="min-w-0 space-y-4">
          <Card title="Statistik">
            <InfoRow label="Skickade 30 dagar">{s30?.sent ?? 0}</InfoRow>
            <InfoRow label="Levererade">{s30?.delivered ?? 0}</InfoRow>
            <InfoRow label="Studsar/klagomål">{s30?.bounced ?? 0}</InfoRow>
            <InfoRow label="Misslyckade">{s30?.failed ?? 0}</InfoRow>
            <InfoRow label="Klick">{s30?.clicked ?? 0}</InfoRow>
            <InfoRow label="Öppnade (opålitligt)">{s30?.opened ?? 0}</InfoRow>
            <InfoRow label="Stoppade av testläge">{s30?.test_blocked ?? 0}</InfoRow>
            <InfoRow label="Skickade totalt">{sAll?.sent ?? 0}</InfoRow>
            <InfoRow label="Senast">{sAll?.last_at ? formatDateTime(sAll.last_at) : "–"}</InfoRow>
          </Card>
          {template && (
            <Card title="Mall">
              <p className="text-[13px] text-gray-800">{template.name}</p>
              <Link href={`/admin/email/mallar/${template.key}`} prefetch={false} className="adm-btn adm-btn-sm mt-2">
                Redigera och förhandsvisa
              </Link>
              <div className="mt-3">
                <TestSendForm templateKey={template.key} recipients={settings.testRecipients} version="live" />
              </div>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
