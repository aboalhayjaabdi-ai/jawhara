import { PageHeader, Card, Badge, Banner } from "@/components/admin/ui";
import { SwitchesForm, GeneralForm, AiForm, DeliveryForm, CartForm, InboundForm, NotificationsForm, SuppressionManager, KnowledgeBase } from "@/components/admin/email/settings-forms";
import { getEmailSettings, AI_CATEGORIES, APPROVAL_RULES, NOTIFICATION_KINDS } from "@/lib/email/system/settings";
import { checkEmailDns } from "@/lib/email/admin/dns";
import { supabaseService } from "@/lib/supabase/service-client";
import { siteUrl } from "@/lib/email/system/design";
import { mcpSecret } from "@/lib/email/claude/secret";
import { DeliveryTimes } from "@/components/admin/email/delivery-times";
import { DeliveryStatsCard } from "@/components/admin/email/delivery-stats-card";
import { getDeliveryStats, deliveryTiming } from "@/lib/email/system/delivery-stats";

export const metadata = { title: "E-postinställningar" };

export default async function EmailSettingsPage() {
  const [settings, { data: suppressions }, { data: kb }, dns, { data: deliveryRules }, { data: collections }, { data: products }] = await Promise.all([
    getEmailSettings({ fresh: true }),
    supabaseService.from("email_suppressions").select("email, scope, reason, source, created_at").order("created_at", { ascending: false }).limit(100),
    supabaseService.from("knowledge_base_entries").select("id, kind, title, content, active, position").order("position").order("title"),
    checkEmailDns("jawhara.se", process.env.INBOUND_EMAIL_DOMAIN ?? null),
    supabaseService.from("delivery_time_rules").select("id, scope, collection_id, product_id, handling_min, handling_max, transit_min, transit_max, note").order("position"),
    supabaseService.from("collections").select("id, title").order("title"),
    supabaseService.from("products").select("id, title").eq("status", "active").order("title").limit(1000),
  ]);
  const stats = await getDeliveryStats().catch(() => null);
  const timings = await Promise.all(["Smycken", "Väskor", "Övrigt"].map(async (c) => [c, await deliveryTiming(c)] as [string, Awaited<ReturnType<typeof deliveryTiming>>]));
  const webhookUrl = `${siteUrl()}/api/webhooks/resend`;
  const env = {
    claude: !!mcpSecret(),
    webhook: !!process.env.RESEND_WEBHOOK_SECRET,
    receiving: !!(process.env.RESEND_RECEIVING_API_KEY || process.env.RESEND_FULL_API_KEY),
    inbound: !!process.env.INBOUND_EMAIL_SECRET,
  };
  const Status = ({ ok }: { ok: boolean }) => <Badge tone={ok ? "success" : "warning"}>{ok ? "Klart" : "Saknas"}</Badge>;

  return (
    <>
      <PageHeader title="Inställningar för e-post" />
      <div className="space-y-4">
        <Card title="Status och säkerhet">
          <SwitchesForm testMode={settings.testMode} divertToTest={settings.divertToTest} paused={settings.automationsPaused} marketing={settings.marketingEnabled} testRecipients={settings.testRecipients} />
        </Card>

        <Card title="Avsändare och svarsadress">
          <GeneralForm senderName={settings.senderName} senderAddress={settings.senderAddress} replyTo={settings.replyTo} marketingSenderAddress={settings.marketingSenderAddress} testRecipients={settings.testRecipients} />
        </Card>

        <section id="ai">
          <Card title="Claude-kundservice (Gmail)">
            {!env.claude && (
              <Banner tone="warning" className="mb-4">
                Jawhara-kopplingen för Claude är inte aktiverad: CLAUDE_MCP_SECRET saknas i Vercel. Se Claude-kundservice i menyn för instruktioner.
              </Banner>
            )}
            <AiForm ai={settings.ai} categories={AI_CATEGORIES} rules={APPROVAL_RULES} />
          </Card>
        </section>

        <Card title="Kunskapsbas och kundserviceregler för Claude">
          <KnowledgeBase entries={(kb ?? []) as any} />
        </Card>

        <section id="leveransstatistik">
          <Card title="Leveransstatistik">
            <DeliveryStatsCard stats={stats} timings={timings} />
          </Card>
        </section>

        <section id="leveranstider">
          <Card title="Leveranstider per produkt">
            <DeliveryTimes rules={(deliveryRules ?? []) as any} collections={(collections ?? []) as any} products={(products ?? []) as any} />
          </Card>
        </section>

        <Card title="Leverans och spårning">
          <DeliveryForm value={settings.delivery} />
        </Card>

        <section id="varukorgar">
          <Card title="Övergivna varukorgar">
            <CartForm value={settings.abandonedCart} />
          </Card>
        </section>

        <Card title="Inkommande mejl">
          <div className="mb-4 space-y-2 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Resend-webhook (leveransstatus och inkommande)</span>
              <Status ok={env.webhook} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Resend-nyckel med läsbehörighet för mottagna mejl</span>
              <Status ok={env.receiving} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Generell inkommande endpoint (valfri)</span>
              <Status ok={env.inbound} />
            </div>
            <p className="text-xs text-gray-600">
              Webhook-URL: <code className="break-all">{webhookUrl}</code>. Händelser: email.received, email.sent, email.delivered, email.delivery_delayed, email.bounced, email.complained, email.opened, email.clicked.
            </p>
          </div>
          <InboundForm value={settings.inbound} />
        </Card>

        <Card title="Notifikationer">
          <NotificationsForm kinds={NOTIFICATION_KINDS} value={settings.notifications} />
        </Card>

        <Card title="Avregistreringar och spärrar">
          <p className="mb-3 text-xs text-gray-600">Kunder avregistrerar sig med länken i varje marknadsföringsmejl, utan inloggning. Studsar och spamklagomål spärrar adressen automatiskt.</p>
          <SuppressionManager rows={(suppressions ?? []) as any} />
        </Card>

        <Card title="Domän och leverans (DNS)">
          <p className="mb-3 text-xs text-gray-600">Endast kontroll. Inget ändras härifrån. Ändra aldrig DNS utan att först veta vad som påverkas (Google Workspace-mejlen använder samma domän).</p>
          <ul className="divide-y divide-gray-100">
            {dns.map((c) => (
              <li key={c.label} className="py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-medium">{c.label}</span>
                  <Badge tone={c.ok === null ? "neutral" : c.ok ? (c.advice ? "warning" : "success") : "critical"}>{c.ok === null ? "Kunde inte kontrolleras" : c.ok ? (c.advice ? "OK, se råd" : "OK") : "Saknas"}</Badge>
                  <code className="w-full break-all text-[11px] text-gray-500">{c.name}{c.value ? `: ${c.value}` : ""}</code>
                </div>
                {c.advice && <p className="mt-1 text-xs text-gray-600">{c.advice}</p>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
