import { missedRuns } from "@/lib/email/claude/schedule";
import Link from "next/link";
import { PageHeader, Card, Banner, Badge, EmptyState } from "@/components/admin/ui";
import { CopyButton } from "@/components/admin/copy-button";
import { ClaudePauseSwitch } from "@/components/admin/email/claude-controls";
import { CATEGORY_LABEL, formatDateTime } from "@/components/admin/email/labels";
import { claudeOverview, type ClaudeRun } from "@/lib/email/admin/claude";
import { getEmailSettings } from "@/lib/email/system/settings";
import { reasonLabel } from "@/lib/email/ai/rules";
import { SCHEDULED_TASK_PROMPT } from "@/lib/email/claude/instructions";
import { siteUrl } from "@/lib/email/system/design";
import { mcpSecret } from "@/lib/email/claude/secret";

export const metadata = { title: "Claude-kundservice" };
export const dynamic = "force-dynamic";

const RUN_STATUS: Record<string, { label: string; tone: "success" | "warning" | "critical" | "info" | "neutral" }> = {
  running: { label: "Pågår", tone: "info" },
  completed: { label: "Klar", tone: "success" },
  partial: { label: "Delvis klar", tone: "warning" },
  failed: { label: "Misslyckades", tone: "critical" },
  abandoned: { label: "Avbröts", tone: "critical" },
  paused: { label: "Pausad", tone: "neutral" },
  locked: { label: "Hoppades över (annan körning pågick)", tone: "neutral" },
};

const DRAFT_STATUS: Record<string, { label: string; tone: "success" | "warning" | "critical" | "info" | "neutral" }> = {
  auto_sent: { label: "Besvarat automatiskt", tone: "success" },
  sent: { label: "Godkänt och skickat", tone: "success" },
  pending_approval: { label: "Väntar på dig", tone: "warning" },
  approved: { label: "Godkänt, skickas vid nästa körning", tone: "info" },
  sending: { label: "Skickas", tone: "info" },
  failed: { label: "Kunde inte skickas", tone: "critical" },
  rejected: { label: "Avvisat", tone: "neutral" },
};

function ago(iso: string | null | undefined): string {
  if (!iso) return "–";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "nyss";
  if (min < 60) return `${min} min sedan`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h sedan`;
  return `${Math.round(h / 24)} dagar sedan`;
}

function duration(r: ClaudeRun): string {
  if (!r.finished_at) return "";
  const s = Math.max(0, Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000));
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
}

function Tile({ label, value, hint, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; href?: string }) {
  const inner = (
    <>
      <div className="text-xs font-medium text-gray-600">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums text-gray-900">{value}</div>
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

export default async function ClaudePage() {
  const [o, settings] = await Promise.all([claudeOverview(), getEmailSettings({ fresh: true })]);
  const ai = settings.ai;
  const connectorReady = !!mcpSecret();
  const mcpUrl = `${siteUrl()}/api/mcp`;
  const active = ai.enabled && !ai.paused;

  const setup = (
    <Card title="Så kopplar du Claude (en gång)">
      <ol className="list-decimal space-y-2 pl-5 text-[13px] text-gray-800">
        <li>
          I Claude: Inställningar → Kopplingar, slå på <strong>Gmail</strong> och logga in med Google-kontot för {ai.gmailAddress || "kundservicens Gmail"}.
        </li>
        <li>
          Lägg till en egen koppling (Add custom connector) med namnet Jawhara och adressen
          <span className="mt-1 flex items-center gap-1">
            <code className="break-all rounded bg-gray-100 px-1.5 py-0.5 text-[12px]">{mcpUrl}</code>
            <CopyButton value={mcpUrl} />
          </span>
          Välj inloggning med API-nyckel (Authorization: Bearer) och klistra in värdet av CLAUDE_MCP_SECRET. {connectorReady ? <Badge tone="success">Nyckeln finns i Vercel</Badge> : <Badge tone="warning">CLAUDE_MCP_SECRET saknas i Vercel</Badge>}
        </li>
        <li>
          Skapa en schemalagd uppgift i Claude (Scheduled → New task), välj <strong>varje timme</strong>, välj ingen mapp (då körs den i molnet även när datorn är avstängd), och klistra in uppgiften nedan. Sätt godkännandeläget så att Gmail- och Jawhara-verktygen får köras i schemalagda körningar.
        </li>
        <li>Fyll i Gmail-adressen och schemat under Inställningar → Claude-kundservice.</li>
      </ol>
      <div className="mt-3">
        <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-gray-700">
          Text till den schemalagda uppgiften <CopyButton value={SCHEDULED_TASK_PROMPT} />
        </div>
        <p className="whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 text-[13px] text-gray-800">{SCHEDULED_TASK_PROMPT}</p>
      </div>
      <p className="mt-3 text-xs text-gray-600">
        Allt körs på ditt Claude-abonnemang: ingen Anthropic API-nyckel och ingen kostnad per anrop. Slå inte på extra användning (usage credits) i Claude om du vill vara säker på att det aldrig kostar något extra. Arbetsinstruktionerna och dina regler hämtas från hemsidan vid varje körning, så du behöver aldrig ändra uppgiften i Claude.
      </p>
    </Card>
  );

  if (!o.ready) {
    return (
      <>
        <PageHeader title="Claude-kundservice" />
        <Banner tone="critical" title="Databasen saknar tabellerna för Claude" className="mb-4">
          Kör migrationen supabase/migrations/0070_email_claude_gmail.sql i Supabase (SQL Editor). Fel: {o.error}
        </Banner>
        {setup}
      </>
    );
  }

  const last = o.lastWorkRun;
  const stale = last && missedRuns(new Date(last.started_at), new Date()) >= 3;
  return (
    <>
      <PageHeader title="Claude-kundservice" subtitle="Claude läser och besvarar kundmejl i Gmail med ditt Claude-abonnemang. Allt nedan kommer från Claudes faktiska körningar." />

      <div className="mb-4 space-y-3">
        {!connectorReady && <Banner tone="warning" title="Jawhara-kopplingen är inte aktiverad">Lägg till CLAUDE_MCP_SECRET i Vercel (en lång slumpmässig sträng) och gör en ny deploy. Se instruktionerna längst ned.</Banner>}
        {!ai.enabled && <Banner tone="warning" title="Claude-kundservicen är avstängd">Slå på den under Inställningar → Claude-kundservice.</Banner>}
        {ai.paused && <Banner tone="warning" title="Claude är pausad">Kundmejl besvaras inte förrän du slår på den igen. Order- och leveransmejl skickas som vanligt.</Banner>}
        {settings.testMode && (
          <Banner tone="info" title="Testläge">
            Claude skickar bara svar till testadresserna ({settings.testRecipients.join(", ") || "inga angivna"}). Alla andra kunder får inget mejl, utan Claude lämnar ett utkast i Gmail-tråden som du kan läsa.
          </Banner>
        )}
        {!last && <Banner tone="info" title="Ingen körning än">När den schemalagda uppgiften i Claude har körts första gången syns den här.</Banner>}
        {last?.status === "abandoned" && <Banner tone="critical" title="Senaste körningen avslutades inte">{last.stop_reason} Obesvarade mejl tas vid nästa körning.</Banner>}
        {stale && active && (
          <Banner tone="warning" title={`Ingen körning sedan ${formatDateTime(last!.started_at)}`}>
            Ditt schema: {ai.scheduleNote || "inte angivet"}. Kontrollera i Claude (Scheduled) att uppgiften är på, att Gmail- och Jawhara-kopplingarna är anslutna och att användningsgränsen inte är nådd.
          </Banner>
        )}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Status" value={!ai.enabled ? "Avstängd" : ai.paused ? "Pausad" : o.running ? "Arbetar nu" : "Aktiv"} hint={`Läge: ${ai.mode === "auto" ? "helautomatiskt" : ai.mode === "approval" ? "godkännande krävs" : "manuellt"}`} />
        <Tile label="Senaste kontroll av Gmail" value={last ? ago(last.started_at) : "–"} hint={last ? formatDateTime(last.started_at) : "ingen körning än"} />
        <Tile label="Nästa körning" value="Enligt ditt schema" hint={`${ai.scheduleNote || "inte angivet"} (Claude rapporterar inte exakt tid)`} />
        <Tile label="Obesvarade kundmejl" value={o.lastFinished?.unanswered_remaining ?? "–"} hint={`rapporterat av senaste körningen · ${o.needsReplyInAdmin} ärenden i inkorgen behöver svar`} href="/admin/email/inkorg" />
        <Tile label="Besvarade automatiskt" value={o.autoSent7d} hint="senaste 7 dagarna" />
        <Tile label="Väntar på dig" value={o.waiting} hint={o.approvedQueued ? `${o.approvedQueued} godkända skickas vid nästa körning` : `${o.approvedSent7d} godkända och skickade senaste 7 dagarna`} href="/admin/email/godkannande" />
        <Tile label="Kunde inte hanteras" value={o.failed7d} hint="senaste 7 dagarna" />
        <Tile label="Körningar" value={o.runs24h} hint="senaste 24 timmarna" />
      </div>

      <div className="mb-5">
        <Card>
          <ClaudePauseSwitch paused={ai.paused} />
        </Card>
      </div>

      {o.problems.length > 0 && (
        <div className="mb-5">
          <Card title="Ärenden Claude inte kunde hantera">
            <ul className="divide-y divide-gray-100">
              {o.problems.map((d) => (
                <li key={d.id} className="py-2.5 text-[13px]">
                  <Link href={`/admin/email/inkorg/${d.conversation_id}`} prefetch={false} className="font-medium hover:underline">
                    {d.email_conversations?.customer_name || d.email_conversations?.customer_email} · {d.email_conversations?.subject || "(inget ämne)"}
                  </Link>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-gray-600">{d.internal_summary}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Card title="Senaste ärenden">
          {o.recent.length === 0 ? (
            <EmptyState title="Inga ärenden än" description="Här syns varje kundmejl Claude har besvarat eller lämnat till dig." />
          ) : (
            <ul className="divide-y divide-gray-100">
              {o.recent.map((d) => {
                const st = DRAFT_STATUS[d.status] ?? { label: d.status, tone: "neutral" as const };
                return (
                  <li key={d.id} className="py-2.5 text-[13px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/admin/email/inkorg/${d.conversation_id}`} prefetch={false} className="min-w-0 break-words font-medium hover:underline">
                        {d.email_conversations?.customer_name || d.email_conversations?.customer_email}
                      </Link>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {d.category && <Badge>{CATEGORY_LABEL[d.category] ?? d.category}</Badge>}
                      <span className="text-xs text-gray-500">{formatDateTime(d.decided_at ?? d.created_at)}</span>
                    </div>
                    {d.internal_summary && <p className="mt-0.5 break-words text-xs text-gray-600">{d.internal_summary}</p>}
                    {d.owner_action && <p className="mt-0.5 break-words text-xs text-blue-800">Åtgärd för dig: {d.owner_action}</p>}
                    {d.status === "pending_approval" && d.approval_reasons?.length > 0 && <p className="mt-0.5 text-xs text-amber-800">{d.approval_reasons.map(reasonLabel).join(", ")}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Körningar">
          {o.runs.length === 0 ? (
            <EmptyState title="Inga körningar än" />
          ) : (
            <ul className="divide-y divide-gray-100">
              {o.runs.map((r) => {
                const st = RUN_STATUS[r.status] ?? { label: r.status, tone: "neutral" as const };
                const work = !["paused", "locked"].includes(r.status);
                return (
                  <li key={r.id} className="py-2.5 text-[13px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{formatDateTime(r.started_at)}</span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {duration(r) && <span className="text-xs text-gray-500">{duration(r)}</span>}
                    </div>
                    {work && (
                      <p className="mt-0.5 text-xs text-gray-600">
                        {r.threads_checked} trådar kontrollerade · {r.replied} besvarade · {r.drafted} utkast · {r.skipped} överhoppade · {r.failed} fel
                        {r.unanswered_remaining != null ? ` · ${r.unanswered_remaining} kvar till nästa körning` : ""}
                      </p>
                    )}
                    {r.stop_reason && <p className="mt-0.5 break-words text-xs text-gray-600">{r.stop_reason}</p>}
                    {r.notes && <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-gray-500">{r.notes}</p>}
                    {r.errors?.length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-red-700">{r.errors.length} fel</summary>
                        <ul className="mt-1 space-y-0.5 text-xs text-red-700">
                          {r.errors.map((e, i) => (
                            <li key={i} className="break-words">
                              {formatDateTime(e.at)}: {e.error}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {setup}
    </>
  );
}
