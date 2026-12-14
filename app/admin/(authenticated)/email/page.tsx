import Link from "next/link";
import { PageHeader, Banner, Card } from "@/components/admin/ui";
import { RangeSelect } from "@/components/admin/email/range-select";
import { NotificationList } from "@/components/admin/email/notification-list";
import { resolveRange } from "@/lib/email/admin/range";
import { overviewStats, listNotifications } from "@/lib/email/admin/queries";
import { getEmailSettings } from "@/lib/email/system/settings";
import { claudeOverview } from "@/lib/email/admin/claude";
import { formatSek } from "@/lib/email/system/format";
import { formatDateTime } from "@/components/admin/email/labels";
import { mcpSecret } from "@/lib/email/claude/secret";

export const metadata = { title: "E-post" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function pct(n: number, d: number): string {
  if (!d) return "–";
  return `${Math.round((n / d) * 1000) / 10} %`;
}

function Tile({ label, value, hint, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; href?: string }) {
  const inner = (
    <>
      <div className="text-xs font-medium text-gray-600">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-gray-500">{hint}</div>}
    </>
  );
  return href ? (
    <Link href={href} prefetch={false} className="adm-card block px-4 py-3 hover:bg-gray-50">
      {inner}
    </Link>
  ) : (
    <div className="adm-card px-4 py-3">{inner}</div>
  );
}

export default async function EmailOverviewPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const range = resolveRange(one(sp.range), one(sp.from), one(sp.to));
  const [s, notifications, settings, claude] = await Promise.all([overviewStats(range.from, range.to), listNotifications(15), getEmailSettings({ fresh: true }), claudeOverview()]);
  const lastClaude = claude.ready ? claude.lastWorkRun : null;
  const inboundConfigured = !!process.env.RESEND_WEBHOOK_SECRET || !!process.env.INBOUND_EMAIL_SECRET;

  return (
    <>
      <PageHeader title="E-post" subtitle={`Statistik för ${range.label.toLowerCase()} (svensk tid)`} actions={<RangeSelect value={range.key} from={one(sp.from)} to={one(sp.to)} />} />

      <div className="mb-4 space-y-3">
        {settings.automationsPaused && (
          <Banner tone="critical" title="Alla automatiska utskick är pausade">
            Inga automatiska mejl skickas. Mejl som blir aktuella väntar i kön. <Link href="/admin/email/installningar" className="adm-link">Ändra i inställningarna</Link>
          </Banner>
        )}
        {settings.testMode && (
          <Banner tone="warning" title="Testläge är på">
            Nya automatiska mejl skapas och loggas men når ingen kund{settings.divertToTest ? ` (de skickas i stället till ${settings.testRecipients.join(", ")})` : ""}. Befintliga mejl (skickat, avbokning, recensioner m.fl.) fungerar som förut. Stäng av testläget när du har granskat systemet.
          </Banner>
        )}
        {(!mcpSecret() || !lastClaude) && (
          <Banner tone="info" title="Claude-kundservicen är inte igång än">
            Claude läser och besvarar kundmejlen i Gmail med ditt Claude-abonnemang. <Link href="/admin/email/claude" className="adm-link">Så kopplar du Claude</Link>
          </Banner>
        )}
        {!inboundConfigured && !lastClaude && <Banner tone="info" title="Inkommande mejl">Kundmejl kommer in i inkorgen när Claude har kopplats till Gmail (eller via Resend-webhooken). Kontaktformuläret hamnar redan här.</Banner>}
      </div>

      <h2 className="mb-2 text-[13px] font-semibold text-gray-900">Kundservice</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Öppna ärenden" value={s.open_conversations} hint={`${s.unread_conversations} olästa`} href="/admin/email/inkorg" />
        <Tile label="Väntar på godkännande" value={s.pending_drafts} href="/admin/email/godkannande" />
        <Tile label="Inkomna kundmejl" value={s.inbound} hint={`${s.conversations_new} nya ärenden`} />
        <Tile label="Svarstid (median)" value={s.median_first_response_minutes == null ? "–" : s.median_first_response_minutes < 120 ? `${Math.round(s.median_first_response_minutes)} min` : `${Math.round(s.median_first_response_minutes / 60)} h`} hint="till första svaret" />
        <Tile label="Manuella svar" value={s.replies_manual} />
        <Tile label="Claude-svar godkända av dig" value={s.replies_ai_approved} hint={`${s.drafts_rejected} avvisade`} />
        <Tile label="Claude-svar automatiskt" value={s.replies_ai_auto} />
        <Tile
          label="Claude senast i Gmail"
          value={lastClaude ? formatDateTime(lastClaude.started_at) : "–"}
          hint={!settings.ai.enabled ? "avstängd" : settings.ai.paused ? "pausad" : lastClaude ? `${lastClaude.replied} besvarade i den körningen` : "ingen körning än"}
          href="/admin/email/claude"
        />
      </div>

      <h2 className="mb-2 text-[13px] font-semibold text-gray-900">Utskick</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Skickade" value={s.sent} hint={`${s.marketing_sent} marknadsföring`} href="/admin/email/historik" />
        <Tile label="Levererade" value={s.delivered} hint={pct(s.delivered, s.sent)} />
        <Tile label="Studsar och klagomål" value={s.bounced + s.complained} hint={`${s.failed} misslyckade`} href="/admin/email/historik?status=bounced" />
        <Tile label="I testläge (ej skickade)" value={s.test_blocked} />
        <Tile label="Öppnade" value={s.opened} hint={`${pct(s.opened, s.sent)} – opålitligt mått`} />
        <Tile label="Klick" value={s.clicked} hint={pct(s.clicked, s.sent)} />
        <Tile label="Avregistreringar och spärrar" value={s.unsubscribes} />
        <Tile label="Kö" value={s.pending_jobs} hint={s.failed_jobs ? `${s.failed_jobs} misslyckade senaste 7 dagarna` : "inga fel"} />
      </div>

      <h2 className="mb-2 text-[13px] font-semibold text-gray-900">Övergivna varukorgar</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Övergivna kassor" value={s.carts_abandoned} href="/admin/email/varukorgar" />
        <Tile label="Påminda" value={s.carts_reminded} />
        <Tile label="Återvunna via påminnelse" value={s.carts_recovered} hint={pct(s.carts_recovered, s.carts_reminded)} />
        <Tile label="Återvunnen omsättning" value={formatSek(s.recovered_revenue)} hint="endast köp efter klick i påminnelsen" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <NotificationList items={notifications as any} />
        <Card title="Om siffrorna">
          <ul className="list-disc space-y-1.5 pl-4 text-xs text-gray-600">
            <li>Bara riktiga händelser räknas. Testmejl och mejl som stoppats av testläget räknas inte som skickade.</li>
            <li>Öppningar mäts med en pixel som Apple Mail och många andra blockerar eller laddar automatiskt. Använd dem bara som en grov indikation.</li>
            <li>Återvunnen omsättning räknas bara när kunden klickade i påminnelsen och sedan köpte inom attributionsfönstret, så samma köp räknas aldrig två gånger.</li>
            <li>Claude-kundservicen körs på ditt Claude-abonnemang. Det finns ingen kostnad per svar att visa.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
