"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import {
  saveGeneralSettings,
  setSwitches,
  saveAiSettings,
  saveSection,
  addSuppression,
  removeSuppression,
  saveKnowledgeEntry,
  deleteKnowledgeEntry,
} from "@/app/admin/(authenticated)/email/actions";
import { SaveSwitch } from "./switch";
import type { AiSettings, DeliverySettings, AbandonedCartSettings, InboundSettings } from "@/lib/email/system/settings";

type R = { ok: boolean; error?: string; message?: string };

function useSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const save = (fn: () => Promise<R>, done = "Sparat") =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast(r.error ?? "Kunde inte spara", { error: true });
      toast(r.message ?? done);
      router.refresh();
    });
  return { pending, save };
}

export function SwitchesForm({ testMode, divertToTest, paused, marketing, testRecipients }: { testMode: boolean; divertToTest: boolean; paused: boolean; marketing: boolean; testRecipients: string[] }) {
  return (
    <div className="space-y-4">
      <SaveSwitch
        initial={paused}
        label="Pausa alla automatiska utskick"
        description="Nödstopp. Gäller både nya och befintliga automatiska mejl. Mejl som blir aktuella väntar i kön och skickas när pausen hävs. Manuella svar fungerar."
        onChange={(v) => setSwitches({ automations_paused: v })}
        okOn="Utskick pausade"
        okOff="Utskick återupptagna"
        confirmOn={() => confirmAction({ title: "Pausa alla automatiska utskick?", confirmLabel: "Pausa", destructive: true })}
      />
      <SaveSwitch
        initial={testMode}
        label="Testläge"
        description="Nya automatiseringar når ingen kund: mejlen skapas och loggas som ”Stoppat av testläge”. Stäng av först när du har granskat mallar och automatiseringar."
        onChange={async (v) => {
          if (!v) {
            const ok = await confirmAction({
              title: "Stänga av testläget?",
              message: "Alla aktiverade automatiseringar börjar skicka mejl till riktiga kunder. Kontrollera att mallarna är publicerade och att Shopifys motsvarande mejl är avstängda.",
              confirmLabel: "Stäng av testläget",
              destructive: true,
            });
            if (!ok) return { ok: false, error: "Avbrutet" };
          }
          return setSwitches({ test_mode: v });
        }}
        okOn="Testläge på"
        okOff="Testläge av – automatiseringarna är live"
      />
      <SaveSwitch
        initial={divertToTest}
        label="Skicka testlägets mejl till testadresserna"
        description={`I testläge skickas mejlen i stället till ${testRecipients.join(", ") || "testadresserna"} med [TEST] i ämnet.`}
        onChange={(v) => setSwitches({ divert_to_test: v })}
      />
      <SaveSwitch
        initial={marketing}
        label="Tillåt marknadsföringsmejl"
        description="Huvudbrytare för all marknadsföring (varukorgspåminnelser, rekommendationer, kampanjer). Skickas bara till kunder med samtycke och alltid med avregistreringslänk."
        onChange={(v) => setSwitches({ marketing_enabled: v })}
        confirmOn={() => confirmAction({ title: "Tillåta marknadsföringsmejl?", message: "Varje marknadsföringsautomation måste fortfarande aktiveras för sig.", confirmLabel: "Tillåt" })}
      />
    </div>
  );
}

export function GeneralForm(props: { senderName: string; senderAddress: string; replyTo: string; marketingSenderAddress: string; testRecipients: string[] }) {
  const { pending, save } = useSave();
  const [v, setV] = useState({ ...props, testRecipients: props.testRecipients.join(", ") });
  const field = (k: keyof typeof v, label: string, help?: string) => (
    <label className="block">
      <span className="adm-label">{label}</span>
      <input className="adm-input w-full" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
      {help && <span className="adm-help mt-1 block">{help}</span>}
    </label>
  );
  return (
    <div className="space-y-3">
      {field("senderName", "Avsändarnamn")}
      {field("senderAddress", "Avsändare för order- och leveransmejl")}
      {field("replyTo", "Svarsadress (kundservice)", "Kunders svar på alla mejl går hit. Får inte vara en no-reply-adress.")}
      {field("marketingSenderAddress", "Avsändare för marknadsföring", "Separat adress så att marknadsföring inte påverkar leveransen av ordermejl.")}
      {field("testRecipients", "Godkända testadresser", "Kommaseparerade. Testmejl skickas aldrig till någon annan adress.")}
      <button
        type="button"
        className="adm-btn-primary"
        disabled={pending}
        onClick={() => save(() => saveGeneralSettings({ ...v, testRecipients: v.testRecipients.split(/[,\s]+/).filter(Boolean) }))}
      >
        Spara
      </button>
    </div>
  );
}

const MODE_LABEL: Record<string, string> = { auto: "Helautomatiskt", approval: "Godkännande krävs", manual: "Manuellt" };

/** Claude-kundservicen (ägarens Claude Pro via Gmail). Inga API-nycklar, modeller eller kostnader här. */
export function AiForm({
  ai,
  categories,
  rules,
}: {
  ai: AiSettings;
  categories: readonly (readonly [string, string])[];
  rules: readonly (readonly [string, string])[];
}) {
  const { pending, save } = useSave();
  const [v, setV] = useState<AiSettings>(ai);
  async function submit() {
    const autoSomewhere = v.mode === "auto" || Object.values(v.categoryModes ?? {}).includes("auto");
    if (autoSomewhere && !(ai.mode === "auto" || Object.values(ai.categoryModes ?? {}).includes("auto"))) {
      const ok = await confirmAction({
        title: "Aktivera helautomatiska svar?",
        message: "Claude skickar då svaren från Gmail utan att du granskar dem. Det gäller inte ärenden där en av dina väntaregler slår till. Så länge testläget är på skickas svar bara till testadresserna. Alla andra får ett utkast i Gmail.",
        confirmLabel: "Aktivera",
        destructive: true,
      });
      if (!ok) return;
    }
    save(() => saveAiSettings(v));
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" className="h-4 w-4" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
          Claude-kundservice på
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" className="h-4 w-4" checked={v.paused} onChange={(e) => setV({ ...v, paused: e.target.checked })} />
          Pausa Claude (order- och leveransmejl fortsätter som vanligt)
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="adm-label">Gmail-adressen Claude svarar från</span>
          <input className="adm-input w-full" type="email" placeholder="support@jawhara.se" value={v.gmailAddress} onChange={(e) => setV({ ...v, gmailAddress: e.target.value })} />
          <span className="adm-help mt-1 block">Samma konto som Gmail-kopplingen i Claude. Används för att känna igen våra egna svar i en tråd.</span>
        </label>
        <label className="block">
          <span className="adm-label">Schemat du har valt i Claude</span>
          <input className="adm-input w-full" placeholder="Varje timme" value={v.scheduleNote} maxLength={80} onChange={(e) => setV({ ...v, scheduleNote: e.target.value })} />
          <span className="adm-help mt-1 block">Visas i översikten. Claude rapporterar inte sitt schema, så här skriver du vad du har valt.</span>
        </label>
      </div>
      <label className="block">
        <span className="adm-label">Läge (standard för alla ärendetyper)</span>
        <select className="adm-select w-full sm:w-72" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value as any })}>
          {Object.entries(MODE_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <span className="adm-help mt-1 block">
          Helautomatiskt: Claude svarar direkt från Gmail. Godkännande krävs: Claude lämnar ett utkast i Gmail-tråden som du skickar själv eller godkänner här. Manuellt: Claude skriver inget.
        </span>
      </label>
      <div>
        <span className="adm-label">Läge per ärendetyp</span>
        <div className="grid gap-2 sm:grid-cols-2">
          {categories.map(([k, l]) => (
            <label key={k} className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2 text-[13px]">
              <span className="min-w-0">{l}</span>
              <select
                className="adm-select adm-input-sm w-auto"
                value={(v.categoryModes as any)?.[k] ?? ""}
                onChange={(e) => {
                  const next = { ...(v.categoryModes ?? {}) } as Record<string, string>;
                  if (e.target.value) next[k] = e.target.value;
                  else delete next[k];
                  setV({ ...v, categoryModes: next as any });
                }}
              >
                <option value="">Standard</option>
                {Object.entries(MODE_LABEL).map(([m, ml]) => (
                  <option key={m} value={m}>
                    {ml}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>
      <div>
        <span className="adm-label">Vänta på mig i stället för att skicka när ärendet gäller</span>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {rules.map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" className="h-4 w-4" checked={(v.holdRules as any)?.[k] === true} onChange={(e) => setV({ ...v, holdRules: { ...v.holdRules, [k]: e.target.checked } as any })} />
              {l}
            </label>
          ))}
        </div>
        <p className="adm-help mt-1">
          Ingen ruta ikryssad: Claude svarar på alla ärenden och meddelar dig när något kräver din åtgärd, till exempel en återbetalning. Claude kan aldrig själv återbetala, ändra ordrar, skapa rabatter eller vidta ekonomiska åtgärder. Det får bara lova det som kunskapsbasen uttryckligen tillåter.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="adm-label">Lägsta säkerhet (0–1, gäller regeln Låg säkerhet)</span>
          <input className="adm-input w-full" inputMode="decimal" value={String(v.minConfidenceForAuto)} onChange={(e) => setV({ ...v, minConfidenceForAuto: Number(e.target.value.replace(",", ".")) as any })} />
        </label>
        <label className="block">
          <span className="adm-label">Max automatiska svar per tråd</span>
          <input className="adm-input w-full" inputMode="numeric" value={String(v.maxAutoRepliesPerThread)} onChange={(e) => setV({ ...v, maxAutoRepliesPerThread: Number(e.target.value) as any })} />
          <span className="adm-help mt-1 block">Skydd mot ändlösa mejlväxlingar med andra system. Därefter blir svaret ett utkast åt dig.</span>
        </label>
      </div>
      <button type="button" className="adm-btn-primary" disabled={pending} onClick={submit}>
        Spara inställningar för Claude
      </button>
    </div>
  );
}

export function DeliveryForm({ value }: { value: DeliverySettings }) {
  const { pending, save } = useSave();
  const [v, setV] = useState(value);
  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={v.stalledCustomerEmail} onChange={(e) => setV({ ...v, stalledCustomerEmail: e.target.checked })} />
        <span>
          Mejla även kunden när leveransen är långsammare än normalt
          <span className="adm-help block">Ett mejl per paket, när paketet tar längre tid än 9 av 10 paket eller spårningen står still längre än vanligt (leveransstatistiken). Spårningen kontrolleras först. Du får alltid en intern varning.</span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="adm-label">Kontrollera spårning var (timmar)</span>
          <input className="adm-input w-full" inputMode="numeric" value={String(v.pollIntervalHours)} onChange={(e) => setV({ ...v, pollIntervalHours: Math.max(1, Number(e.target.value) || 6) })} />
        </label>
        <label className="block">
          <span className="adm-label">Sluta bevaka efter (dagar)</span>
          <input className="adm-input w-full" inputMode="numeric" value={String(v.pollMaxDays)} onChange={(e) => setV({ ...v, pollMaxDays: Math.max(7, Number(e.target.value) || 60) })} />
        </label>
      </div>
      <button type="button" className="adm-btn-primary" disabled={pending} onClick={() => save(() => saveSection("delivery", v))}>
        Spara
      </button>
    </div>
  );
}

export function CartForm({ value }: { value: AbandonedCartSettings }) {
  const { pending, save } = useSave();
  const [v, setV] = useState(value);
  const num = (k: keyof AbandonedCartSettings, label: string, help?: string) => (
    <label className="block">
      <span className="adm-label">{label}</span>
      <input className="adm-input w-full" inputMode="decimal" value={String(v[k])} onChange={(e) => setV({ ...v, [k]: Math.max(0, Number(e.target.value.replace(",", ".")) || 0) })} />
      {help && <span className="adm-help mt-1 block">{help}</span>}
    </label>
  );
  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={v.shopifyEmailsDisabled} onChange={(e) => setV({ ...v, shopifyEmailsDisabled: e.target.checked })} />
        <span>
          Jag har stängt av Shopifys egna mejl om övergivna kassor
          <span className="adm-help block">Krävs för att påminnelser ska skickas härifrån, så att kunden aldrig får dubbla mejl.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={v.requireConsent} onChange={(e) => setV({ ...v, requireConsent: e.target.checked })} />
        <span>
          Kräv marknadsföringssamtycke
          <span className="adm-help block">Rekommenderas. Påminnelser är marknadsföring och kräver en giltig rättslig grund.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={v.discountEnabled} onChange={(e) => setV({ ...v, discountEnabled: e.target.checked })} />
        <span>Erbjud rabatt i den andra påminnelsen</span>
      </label>
      {v.discountEnabled && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="adm-label">Rabattkod</span>
            <input className="adm-input w-full" value={v.discountCode} onChange={(e) => setV({ ...v, discountCode: e.target.value })} />
          </label>
          <label className="block">
            <span className="adm-label">Beskrivning</span>
            <input className="adm-input w-full" value={v.discountText} onChange={(e) => setV({ ...v, discountText: e.target.value })} placeholder="10 % på din beställning" />
          </label>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        {num("crossFlowCooldownHours", "Spärr mot andra mejl (timmar)", "Ingen påminnelse om kunden fått ett annat automatiskt mejl inom tiden.")}
        {num("attributionDays", "Attributionsfönster (dagar)")}
        {num("minValue", "Minsta varukorgsvärde (kr)")}
      </div>
      <p className="adm-help">Fördröjningarna (1 timme och 24 timmar) ställs in på respektive automation.</p>
      <button type="button" className="adm-btn-primary" disabled={pending} onClick={() => save(() => saveSection("abandoned_cart", v))}>
        Spara
      </button>
    </div>
  );
}

export function InboundForm({ value }: { value: InboundSettings }) {
  const { pending, save } = useSave();
  const [plus, setPlus] = useState(value.plusAddressing);
  const [ignore, setIgnore] = useState(value.ignoreSenders.join("\n"));
  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={plus} onChange={(e) => setPlus(e.target.checked)} />
        <span>
          Använd plus-adresser för trådning (support+c…@)
          <span className="adm-help block">Gör att kundens svar alltid hamnar i rätt tråd. Slå bara på om brevlådan tar emot plus-adresser (Google Workspace gör det).</span>
        </span>
      </label>
      <label className="block">
        <span className="adm-label">Ignorera avsändare</span>
        <textarea className="adm-textarea w-full font-mono text-xs" rows={4} value={ignore} onChange={(e) => setIgnore(e.target.value)} />
        <span className="adm-help mt-1 block">En per rad: hel adress, domän, eller början på en adress (t.ex. noreply@).</span>
      </label>
      <button
        type="button"
        className="adm-btn-primary"
        disabled={pending}
        onClick={() => save(() => saveSection("inbound", { plusAddressing: plus, ignoreSenders: ignore.split(/\n+/).map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 100) }))}
      >
        Spara
      </button>
    </div>
  );
}

export function NotificationsForm({ kinds, value }: { kinds: readonly (readonly [string, string, string])[]; value: Record<string, boolean> }) {
  const { pending, save } = useSave();
  const [v, setV] = useState(value);
  const PRIO: Record<string, string> = { urgent: "brådskande", high: "hög", normal: "normal", low: "låg" };
  return (
    <div className="space-y-3">
      <div className="grid gap-1.5 sm:grid-cols-2">
        {kinds.map(([k, l, p]) => (
          <label key={k} className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="h-4 w-4" checked={v[k] !== false} onChange={(e) => setV({ ...v, [k]: e.target.checked })} />
            <span>
              {l} <span className="text-xs text-gray-500">({PRIO[p]})</span>
            </span>
          </label>
        ))}
      </div>
      <button type="button" className="adm-btn-primary" disabled={pending} onClick={() => save(() => saveSection("notifications", v))}>
        Spara
      </button>
    </div>
  );
}

export function SuppressionManager({ rows }: { rows: Array<{ email: string; scope: string; reason: string; source: string | null; created_at: string }> }) {
  const { pending, save } = useSave();
  const [email, setEmail] = useState("");
  const [scope, setScope] = useState<"marketing" | "all">("marketing");
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input className="adm-input w-full" placeholder="E-postadress" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-postadress att spärra" />
        <select className="adm-select w-full sm:w-auto" value={scope} onChange={(e) => setScope(e.target.value as any)} aria-label="Omfattning">
          <option value="marketing">Ingen marknadsföring</option>
          <option value="all">Inga mejl alls</option>
        </select>
        <button type="button" className="adm-btn whitespace-nowrap" disabled={pending || !email.trim()} onClick={() => save(() => addSuppression(email, scope, "Spärrad manuellt"), "Adressen spärrades")}>
          Spärra
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-[13px] text-gray-500">Inga avregistreringar eller spärrar.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
          {rows.map((r) => (
            <li key={r.email} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1 break-all">{r.email}</span>
              <span className="adm-badge">{r.scope === "all" ? "Alla mejl" : "Marknadsföring"}</span>
              <span className="w-full text-xs text-gray-500 sm:w-auto">
                {r.reason} · {new Date(r.created_at).toLocaleDateString("sv-SE")}
              </span>
              <button
                type="button"
                className="adm-btn adm-btn-sm"
                disabled={pending}
                onClick={async () => {
                  if (await confirmAction({ title: `Ta bort spärren för ${r.email}?`, message: "Gör bara detta om kunden själv har bett om det. Marknadsföring kräver fortfarande samtycke.", confirmLabel: "Ta bort spärr", destructive: true }))
                    save(() => removeSuppression(r.email), "Spärren togs bort");
                }}
              >
                Ta bort
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type KbEntry = { id: string; kind: string; title: string; content: string; active: boolean; position: number };

export function KnowledgeBase({ entries }: { entries: KbEntry[] }) {
  const { pending, save } = useSave();
  const [editing, setEditing] = useState<Partial<KbEntry> | null>(null);
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-600">
        Claude läser det här vid varje körning, tillsammans med köpvillkoren, frakt- och retursidan, vanliga frågor och verifierad orderdata. Ändringar gäller från nästa körning, utan att du ändrar något i Claude. Skriv både fakta (leveranstider, material) och dina regler för hur ärenden ska hanteras, till exempel: ”Skadad produkt: be om en bild och erbjud ny produkt eller full återbetalning, kunden väljer” eller ”Kompensation: lova aldrig något, säg att jag återkommer”. Claude lovar bara det som uttryckligen står här.
      </p>
      <ul className="space-y-2">
        {entries.map((e) => (
          <li key={e.id} className="rounded-lg border border-gray-200 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold">{e.title}</span>
              <span className="adm-badge">{e.kind}</span>
              {!e.active && <span className="adm-badge adm-badge-warning">Inaktiv</span>}
              <span className="ml-auto flex gap-1.5">
                <button type="button" className="adm-btn adm-btn-sm" onClick={() => setEditing(e)}>
                  Redigera
                </button>
                <button
                  type="button"
                  className="adm-btn adm-btn-sm"
                  disabled={pending}
                  onClick={async () => {
                    if (await confirmAction({ title: `Ta bort ”${e.title}”?`, confirmLabel: "Ta bort", destructive: true })) save(() => deleteKnowledgeEntry(e.id), "Borttagen");
                  }}
                >
                  Ta bort
                </button>
              </span>
            </div>
            <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-gray-600">{e.content}</p>
          </li>
        ))}
      </ul>
      {editing ? (
        <div className="space-y-2 rounded-lg border border-gray-300 p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
            <input className="adm-input w-full" placeholder="Rubrik" value={editing.title ?? ""} onChange={(e) => setEditing({ ...editing, title: e.target.value })} aria-label="Rubrik" />
            <input className="adm-input w-full" placeholder="Typ (t.ex. leverans)" value={editing.kind ?? ""} onChange={(e) => setEditing({ ...editing, kind: e.target.value })} aria-label="Typ" />
          </div>
          <textarea className="adm-textarea w-full" rows={6} placeholder="Fakta eller regel som Claude ska följa" value={editing.content ?? ""} onChange={(e) => setEditing({ ...editing, content: e.target.value })} aria-label="Text" />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="h-4 w-4" checked={editing.active !== false} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} />
            Aktiv
          </label>
          <div className="flex gap-2">
            <button type="button" className="adm-btn" onClick={() => setEditing(null)}>
              Avbryt
            </button>
            <button
              type="button"
              className="adm-btn-primary"
              disabled={pending}
              onClick={() =>
                save(async () => {
                  const r = await saveKnowledgeEntry({ id: editing.id ?? null, kind: editing.kind ?? "fakta", title: editing.title ?? "", content: editing.content ?? "", active: editing.active !== false, position: editing.position ?? 0 });
                  if (r.ok) setEditing(null);
                  return r;
                })
              }
            >
              Spara
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="adm-btn" onClick={() => setEditing({ kind: "fakta", active: true })}>
          Lägg till fakta
        </button>
      )}
    </div>
  );
}
