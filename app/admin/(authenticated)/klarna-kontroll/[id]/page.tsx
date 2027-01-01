import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { Badge, Banner, Card, InfoRow, PageHeader } from "@/components/admin/ui";
import { DecisionButtons, RetryButton } from "@/components/admin/klarna-control/controls";
import { callBetalkontroll, isConfigured, type LogEvent, type Review, type Status } from "@/lib/betalkontroll/client";
import { optionLabel, refundLabel, statusLabel } from "@/lib/betalkontroll/labels";
import { isRestrictedRole } from "@/lib/admin/permissions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Klarna-kontroll" };

const BASE = "/admin/klarna-kontroll";
const time = (t: string | null) => (t ? new Date(t).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" }) : "–");
const S = ({ s }: { s: ReturnType<typeof statusLabel> }) => (s ? <Badge tone={s.tone}>{s.label}</Badge> : <>–</>);

export default async function KlarnaReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (isRestrictedRole(admin.role)) redirect("/admin/orders");
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();
  if (!isConfigured()) redirect(BASE);

  let data: { order: Review; events: LogEvent[] }, live: boolean;
  try {
    const [d, s] = await Promise.all([callBetalkontroll<{ order: Review; events: LogEvent[] }>({ action: "order", id }), callBetalkontroll<Status>({ action: "status" })]);
    data = d; live = s.mode === "live";
  } catch (e) {
    return <div className="adm-page-narrow"><PageHeader title="Klarna-kontroll" backHref={BASE} /><Banner tone="critical">{(e as Error).message}</Banner></div>;
  }
  const { order: r, events } = data;
  const open = r.mode === "live" && live && !r.done;

  return (
    <div className="adm-page-narrow space-y-4">
      <PageHeader title={r.order_name} backHref={BASE} badges={<><S s={statusLabel(r.status)} />{r.mode === "test" && <Badge>Test, inget ändrades</Badge>}</>} subtitle={`Lagd ${time(r.order_created_at)}`} />
      {r.last_error && <Banner tone="critical" title="Senaste felet">{r.last_error}</Banner>}
      {open && r.status === "manual_review" && <Card title="Ditt beslut"><p className="mb-3 text-[13px]">{r.reason}</p><DecisionButtons id={id} name={r.order_name} /></Card>}
      <Card title="Status">
        <InfoRow label="Betalningsalternativ">{optionLabel(r)}</InfoRow>
        <InfoRow label="Beslut">{r.reason ?? "–"}{r.decided_by && r.decided_by !== "system" ? " (manuellt beslut)" : ""}</InfoRow>
        <InfoRow label="Leverans"><S s={statusLabel(r.hold_status)} /></InfoRow>
        <InfoRow label="Betalning"><S s={statusLabel(r.capture_status)} /></InfoRow>
        <InfoRow label="Avbrytning"><S s={statusLabel(r.cancel_status)} /> {r.cancelled_at && time(r.cancelled_at)}</InfoRow>
        <InfoRow label="Återbetalning"><S s={refundLabel(r)} /></InfoRow>
        <InfoRow label="Rabattkod">{r.discount_code ?? <S s={statusLabel(r.discount_status)} />}</InfoRow>
        <InfoRow label="Mejl"><S s={statusLabel(r.email_status)} /></InfoRow>
        {open && r.status !== "manual_review" && <div className="mt-3"><RetryButton id={id} /></div>}
      </Card>
      {r.evidence && (
        <Card title="Underlag från betalningen">
          <div className="break-words text-[13px]">
            {r.evidence.found ? r.evidence.found.map((f) => <div key={f.path}>{f.path} = {f.value}</div>) : <><p className="mb-1 text-gray-500">Fält som finns (bara namn, inga värden):</p>{r.evidence.fields?.join(", ") || "Inga."}</>}
          </div>
        </Card>
      )}
      <Card title="Händelser">
        <ul className="space-y-1.5 text-[13px]">{events.map((e) => <li key={e.id} className="break-words"><span className="text-gray-500">{time(e.at)}</span> {e.event}{e.detail && `: ${e.detail}`}</li>)}</ul>
      </Card>
    </div>
  );
}
