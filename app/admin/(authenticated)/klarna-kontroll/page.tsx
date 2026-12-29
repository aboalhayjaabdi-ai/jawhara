import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { Badge, Banner, Card, EmptyState, IndexTabs, PageHeader, Pagination, pageHref } from "@/components/admin/ui";
import { AutomationSwitch, TestMailButton } from "@/components/admin/klarna-control/controls";
import { callBetalkontroll, isConfigured, type LogEvent, type Preflight, type Review, type Run, type Status } from "@/lib/betalkontroll/client";
import { optionLabel, refundLabel, statusLabel } from "@/lib/betalkontroll/labels";
import { isRestrictedRole } from "@/lib/admin/permissions";

// Visar det fristående betalsystemet. Sidan läser bara via dess signerade API, aldrig från Shopify.

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Klarna-kontroll" };

type SP = Record<string, string | string[] | undefined>;
const BASE = "/admin/klarna-kontroll";
const TABS = [["Alla", undefined], ["Granskas", "granskas"], ["Godkända", "godkanda"], ["Nekade", "nekade"], ["Avbrutna", "avbrutna"], ["Rabattkoder och mejl", "rabattkoder"], ["Problem", "problem"], ["Körningar", "korningar"], ["Fellogg", "fellogg"], ["Automatik", "automatik"]] as const;
const time = (t: string | null) => (t ? new Date(t).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" }) : "–");
const Status_ = ({ s }: { s: ReturnType<typeof statusLabel> }) => (s ? <Badge tone={s.tone}>{s.label}</Badge> : <span className="text-gray-400">–</span>);
const idOf = (gid: string) => gid.split("/").pop();

export default async function KlarnaControlPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await requireAdmin();
  if (isRestrictedRole(admin.role)) redirect("/admin/orders");
  const sp = await searchParams;
  const view = TABS.find(([, v]) => v === sp.visa)?.[1];
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);

  if (!isConfigured()) {
    return (
      <div className="adm-page">
        <PageHeader title="Klarna-kontroll" />
        <Banner tone="info" title="Betalsystemet är inte anslutet ännu">Sektionen börjar fungera när betalsystemet är driftsatt och dess adress och nyckel är inlagda i hemsidans Vercel-projekt.</Banner>
      </div>
    );
  }

  let status: Status | null = null, content: React.ReactNode = null, error: string | null = null;
  try {
    [status, content] = await Promise.all([callBetalkontroll<Status>({ action: "status" }), body()]);
  } catch (e) {
    error = (e as Error).message;
  }

  return (
    <div className="adm-page">
      <PageHeader
        title="Klarna-kontroll"
        badges={status && (
          <>
            <Badge tone={status.mode === "live" ? "success" : "neutral"}>{status.mode === "live" ? "Automatik på" : "Automatik av (testläge)"}</Badge>
            <Badge tone={status.health.ok ? "success" : "critical"}>{status.health.ok ? "Fungerar" : "Kontrollen står still"}</Badge>
          </>
        )}
        subtitle={status && `Senaste kontroll: ${time(status.health.last)}`}
      />
      {error && <Banner tone="critical" className="mb-4">{error}</Banner>}
      {status && status.missing.length > 0 && <Banner tone="warning" className="mb-4" title="Inställningar saknas i betalsystemet">{status.missing.join(", ")}</Banner>}
      {status?.health.error && <Banner tone="critical" className="mb-4" title="Senaste kontrollen misslyckades">{status.health.error}</Banner>}
      {status && status.stats.manual > 0 && view !== "granskas" && (
        <Banner tone="warning" className="mb-4" action={<Link href={`${BASE}?visa=granskas`} className="adm-btn">Visa</Link>}>{status.stats.manual === 1 ? "1 order väntar" : `${status.stats.manual} ordrar väntar`} på ditt beslut.</Banner>
      )}
      <IndexTabs basePath={BASE} sp={sp} match={["visa"]} label="Klarna-kontroll" tabs={TABS.map(([label, visa]) => ({ label, params: { visa } }))} />
      <div className="mt-4">{content}</div>
    </div>
  );

  async function body() {
    if (view === "korningar") {
      const { runs } = await callBetalkontroll<{ runs: Run[] }>({ action: "runs" });
      return (
        <section className="adm-card overflow-x-auto">
          <table className="adm-table w-full whitespace-nowrap">
            <thead><tr><th>Startad</th><th>Resultat</th><th>Tid</th><th>Nya ordrar</th><th>Behandlade</th><th>Fel</th></tr></thead>
            <tbody>{runs.map((r) => (
              <tr key={r.id}>
                <td>{time(r.started_at)}</td>
                <td><Badge tone={r.ok ? "success" : r.ok === false ? "critical" : "warning"}>{r.ok ? "Klar" : r.ok === false ? "Misslyckades" : "Inte avslutad"}</Badge></td>
                <td>{r.finished_at ? `${((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000).toFixed(1)} s` : "–"}</td>
                <td>{r.fresh ?? "–"}</td><td>{r.handled ?? "–"}</td><td className="whitespace-normal">{r.error ?? "–"}</td>
              </tr>
            ))}</tbody>
          </table>
          {runs.length === 0 && <EmptyState title="Inga körningar ännu" />}
        </section>
      );
    }
    if (view === "fellogg") {
      const { errors } = await callBetalkontroll<{ errors: LogEvent[] }>({ action: "errors" });
      return (
        <section className="adm-card">
          <ul className="divide-y divide-gray-100">{errors.map((e) => (
            <li key={e.id} className="px-4 py-3 text-[13px]">
              <div className="text-gray-500">{time(e.at)}{e.order_gid && <> · <Link className="underline" href={`${BASE}/${idOf(e.order_gid)}`}>{e.order_name ?? "Order"}</Link></>}</div>
              <div className="break-words">{e.detail ?? e.event}</div>
            </li>
          ))}</ul>
          {errors.length === 0 && <EmptyState title="Inga fel" />}
        </section>
      );
    }
    if (view === "automatik") {
      const [s, pf] = await Promise.all([callBetalkontroll<Status>({ action: "status" }), callBetalkontroll<Preflight>({ action: "preflight" }, 30_000)]);
      return (
        <div className="space-y-4 text-[13px]">
          <Card title="Går Klarna-alternativet att läsa? (30 dagar)">
            {s.stats.options.length === 0 ? "Inga Klarna-ordrar ännu." : <ul className="list-disc pl-5">{s.stats.options.map((o) => <li key={o.option ?? "-"}>{o.option ? optionLabel({ option: o.option, method: null }) : "Kunde inte identifieras"}: {o.n} st</li>)}</ul>}
          </Card>
          <Card title="Krav för att slå på automatiken">
            <ul className="space-y-2">{pf.checks.map((c) => <li key={c.text} className="flex items-start gap-2"><Badge tone={c.ok ? "success" : "critical"}>{c.ok ? "Klart" : "Saknas"}</Badge><span className="min-w-0 break-words">{c.text}</span></li>)}</ul>
          </Card>
          <Card title="Automatik">
            {admin.role === "admin" ? <AutomationSwitch live={s.mode === "live"} ready={pf.ok} /> : "Bara rollen admin kan slå på och av automatiken."}
          </Card>
          <Card title="Kundmejlet">
            <p className="mb-2 font-semibold">{pf.mail.subject}</p>
            <p className="mb-3 whitespace-pre-wrap">{pf.mail.text}</p>
            <TestMailButton disabled={s.missing.some((m) => ["RESEND_API_KEY", "MAIL_FROM", "ALERT_EMAIL"].includes(m))} />
          </Card>
        </div>
      );
    }
    const { orders } = await callBetalkontroll<{ orders: Review[] }>({ action: "list", filter: view ?? "alla", offset: (page - 1) * 50 });
    if (orders.length === 0) return <section className="adm-card"><EmptyState title="Inga ordrar här" /></section>;
    return (
      <>
        <section className="adm-card overflow-x-auto">
          <table className="adm-table w-full whitespace-nowrap">
            <thead><tr><th>Order</th><th>Lagd</th><th>Betalningsalternativ</th><th>Granskning</th><th>Avbrytning</th><th>Återbetalning</th><th>Rabattkod</th><th>Mejl</th></tr></thead>
            <tbody>{orders.slice(0, 50).map((r) => (
              <tr key={r.order_gid}>
                <td><Link className="font-semibold underline" href={`${BASE}/${idOf(r.order_gid)}`}>{r.order_name}</Link>{r.attention && <Badge tone="critical" className="ml-2">Åtgärd krävs</Badge>}{r.mode === "test" && <Badge className="ml-2">Test</Badge>}</td>
                <td>{time(r.order_created_at)}</td><td>{optionLabel(r)}</td>
                <td><Status_ s={statusLabel(r.status)} /></td><td><Status_ s={statusLabel(r.cancel_status)} /></td><td><Status_ s={refundLabel(r)} /></td>
                <td>{r.discount_code ?? <Status_ s={statusLabel(r.discount_status)} />}</td><td><Status_ s={statusLabel(r.email_status)} /></td>
              </tr>
            ))}</tbody>
          </table>
        </section>
        <Pagination prevHref={page > 1 ? pageHref(BASE, sp, page - 1) : null} nextHref={orders.length > 50 ? pageHref(BASE, sp, page + 1) : null} />
      </>
    );
  }
}
