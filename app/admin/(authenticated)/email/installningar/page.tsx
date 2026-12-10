import { PageHeader, Card, Badge, Banner } from "@/components/admin/ui";
import { SwitchesForm, GeneralForm, AiForm, DeliveryForm, CartForm, InboundForm, NotificationsForm, SuppressionManager, KnowledgeBase } from "@/components/admin/email/settings-forms";
import { getEmailSettings, AI_CATEGORIES, APPROVAL_RULES, AI_MODELS, NOTIFICATION_KINDS } from "@/lib/email/system/settings";
import { aiSpend, aiConfigured } from "@/lib/email/ai/client";
import { checkEmailDns } from "@/lib/email/admin/dns";
import { supabaseService } from "@/lib/supabase/service-client";
import { siteUrl } from "@/lib/email/system/design";

export const metadata = { title: "E-postinställningar" };

export default async function EmailSettingsPage() {
  const [settings, spend, { data: suppressions }, { data: kb }, dns] = await Promise.all([
    getEmailSettings({ fresh: true }),
    aiSpend(),
    supabaseService.from("email_suppressions").select("email, scope, reason, source, created_at").order("created_at", { ascending: false }).limit(100),
    supabaseService.from("knowledge_base_entries").select("id, kind, title, content, active, position").order("position").order("title"),
    checkEmailDns("jawhara.se", process.env.INBOUND_EMAIL_DOMAIN ?? null),
  ]);
  const webhookUrl = `${siteUrl()}/api/webhooks/resend`;
  const env = {
    anthropic: aiConfigured(),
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
          <Card title="AI-kundservice">
            {!env.anthropic && (
              <Banner tone="warning" className="mb-4">
                ANTHROPIC_API_KEY saknas i Vercel. Lägg till nyckeln under Project → Settings → Environment Variables och gör en ny deploy.
              </Banner>
            )}
            <AiForm ai={settings.ai} categories={AI_CATEGORIES} rules={APPROVAL_RULES} models={AI_MODELS.map((m) => ({ id: m.id, label: `${m.label} – $${m.inputPerMTok}/$${m.outputPerMTok} per miljon tokens` }))} spend={spend} />
          </Card>
        </section>

        <Card title="Kunskapsbas för AI">
          <KnowledgeBase entries={(kb ?? []) as any} />
        </Card>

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
