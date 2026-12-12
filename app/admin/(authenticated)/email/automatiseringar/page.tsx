import Link from "next/link";
import { PageHeader, Banner, Badge } from "@/components/admin/ui";
import { AutomationToggle } from "@/components/admin/email/automation-client";
import { listAutomationStates } from "@/lib/email/system/automation-state";
import { AUTOMATION_CATEGORIES, describeDelay, type AutomationCategory } from "@/lib/email/system/registry";
import { automationStats } from "@/lib/email/admin/queries";
import { getEmailSettings } from "@/lib/email/system/settings";
import { supabaseService } from "@/lib/supabase/service-client";

export const metadata = { title: "Automatiseringar" };

const HANDLED_BY: Record<string, string> = {
  shopify: "Skickas av Shopify",
  existing: "Befintligt flöde",
  manual: "Skickas manuellt",
  jawhara: "",
};

export default async function AutomationsPage() {
  const now = new Date();
  const [states, stats, settings, { data: review }] = await Promise.all([
    listAutomationStates(),
    automationStats(new Date(now.getTime() - 30 * 86_400_000), now),
    getEmailSettings({ fresh: true }),
    supabaseService.from("store_settings").select("value").eq("key", "review_request_emails_enabled").maybeSingle(),
  ]);
  const groups = Object.keys(AUTOMATION_CATEGORIES) as AutomationCategory[];

  return (
    <>
      <PageHeader title="Automatiseringar" subtitle="Alla automatiska mejl, vad som utlöser dem och om de är på. Statistiken gäller de senaste 30 dagarna." />
      <div className="mb-4 space-y-3">
        {settings.testMode && (
          <Banner tone="warning" title="Testläge är på">
            Automatiseringar märkta ”Aktiveras efter verifiering” är påslagna men når ingen kund förrän du stänger av testläget. Befintliga flöden påverkas inte av testläget.
          </Banner>
        )}
        {!settings.marketingEnabled && <Banner tone="info">Marknadsföring är avstängd. Marknadsföringsmejl kan inte aktiveras förrän den slås på under Inställningar.</Banner>}
      </div>
      <div className="space-y-5">
        {groups.map((g) => {
          const list = states.filter((s) => s.def.category === g);
          if (!list.length) return null;
          return (
            <section key={g}>
              <h2 className="mb-2 text-[13px] font-semibold text-gray-900">{AUTOMATION_CATEGORIES[g]}</h2>
              <ul className="adm-card divide-y divide-gray-100 overflow-hidden">
                {list.map((s) => {
                  const st = stats.get(s.def.key);
                  const enabled = s.def.key === "review_request" ? s.enabled && review?.value === true : s.enabled;
                  const manualOnly = s.def.handledBy === "manual";
                  return (
                    <li key={s.def.key} className="flex items-start gap-3 px-4 py-3">
                      <Link href={`/admin/email/automatiseringar/${s.def.key}`} prefetch={false} className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-gray-900">{s.def.name}</span>
                          {HANDLED_BY[s.def.handledBy] && <Badge>{HANDLED_BY[s.def.handledBy]}</Badge>}
                          {s.def.isMarketing && <Badge tone="info">Marknadsföring</Badge>}
                          {enabled && s.def.activateAfterVerification && settings.testMode && <Badge tone="warning">Aktiveras efter verifiering</Badge>}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-gray-600">{s.def.description}</div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                          <span>{s.def.trigger}</span>
                          {s.def.defaultDelayMinutes !== null && <span>Fördröjning: {describeDelay(s.def, s.delayMinutes, s.customDelay)}</span>}
                          {st && <span>{st.sent} skickade{st.test_blocked ? ` · ${st.test_blocked} i test` : ""}{st.bounced ? ` · ${st.bounced} studsar` : ""}</span>}
                        </div>
                      </Link>
                      {!manualOnly && <AutomationToggle automationKey={s.def.key} name={s.def.name} initial={enabled} isMarketing={s.def.isMarketing} disabledReason={s.def.isMarketing && !settings.marketingEnabled && !enabled ? "Marknadsföring avstängd" : null} />}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
