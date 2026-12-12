"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { setAutomationEnabled, updateAutomation, sendTemplateTest } from "@/app/admin/(authenticated)/email/actions";
import { SwitchButton } from "./switch";

export function AutomationToggle({ automationKey, name, initial, isMarketing, disabledReason }: { automationKey: string; name: string; initial: boolean; isMarketing: boolean; disabledReason?: string | null }) {
  const router = useRouter();
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  async function toggle() {
    const next = !on;
    if (next) {
      const ok = await confirmAction({
        title: `Aktivera ”${name}”?`,
        message: isMarketing ? "Marknadsföringsmejl skickas bara till kunder med samtycke och har alltid en avregistreringslänk." : "Mejlet skickas automatiskt när villkoren uppfylls. I testläge når det ingen kund.",
        confirmLabel: "Aktivera",
      });
      if (!ok) return;
    }
    setOn(next);
    start(async () => {
      const r = await setAutomationEnabled(automationKey, next);
      if (!r.ok) {
        setOn(!next);
        toast(r.error, { error: true });
      } else {
        toast(next ? "Aktiverad" : "Avstängd");
        router.refresh();
      }
    });
  }
  return <SwitchButton on={on} label={`${name}: ${on ? "på" : "av"}`} disabled={pending || !!disabledReason} onClick={toggle} />;
}

export type ConfigField = { key: string; label: string; type: "text" | "textarea" | "checkbox"; help?: string };

export function AutomationSettingsForm({
  automationKey,
  delayEditable,
  statsDriven = null,
  delayMinutes,
  delayUnit,
  fields,
  config,
}: {
  automationKey: string;
  delayEditable: boolean;
  statsDriven?: string | null;
  delayMinutes: number | null;
  delayUnit: "minutes" | "hours" | "days";
  fields: ConfigField[];
  config: Record<string, unknown>;
}) {
  const router = useRouter();
  const factor = delayUnit === "days" ? 1440 : delayUnit === "hours" ? 60 : 1;
  const [delay, setDelay] = useState(delayMinutes == null ? "" : String(Math.round((delayMinutes / factor) * 100) / 100));
  const [values, setValues] = useState<Record<string, unknown>>(() => Object.fromEntries(fields.map((f) => [f.key, config[f.key] ?? (f.type === "checkbox" ? false : "")])));
  const [pending, start] = useTransition();
  if (!delayEditable && fields.length === 0) return <p className="text-[13px] text-gray-600">Den här automationen har inga inställningar.</p>;
  function save() {
    const minutes = delay.trim() === "" ? null : Math.round(Number(delay.replace(",", ".")) * factor);
    if (delayEditable && (minutes === null ? !statsDriven : !Number.isFinite(minutes) || minutes < 0)) return void toast("Ange en giltig fördröjning", { error: true });
    start(async () => {
      const r = await updateAutomation(automationKey, { delayMinutes: delayEditable ? minutes : undefined, config: values });
      if (!r.ok) return void toast(r.error, { error: true });
      toast("Sparat");
      router.refresh();
    });
  }
  const unitLabel = delayUnit === "days" ? "dagar" : delayUnit === "hours" ? "timmar" : "minuter";
  return (
    <div className="space-y-3">
      {delayEditable && (
        <label className="block">
          <span className="adm-label">Fördröjning ({unitLabel})</span>
          <input className="adm-input w-full sm:w-40" inputMode="decimal" value={delay} placeholder={statsDriven ? "Automatisk" : undefined} onChange={(e) => setDelay(e.target.value)} />
          {statsDriven && <span className="adm-help mt-1 block">Lämna tomt för automatisk tid: {statsDriven.charAt(0).toLowerCase() + statsDriven.slice(1)}. Räknas om varje dag.</span>}
        </label>
      )}
      {fields.map((f) =>
        f.type === "checkbox" ? (
          <label key={f.key} className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={!!values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })} />
            <span>
              {f.label}
              {f.help && <span className="adm-help block">{f.help}</span>}
            </span>
          </label>
        ) : (
          <label key={f.key} className="block">
            <span className="adm-label">{f.label}</span>
            {f.type === "textarea" ? (
              <textarea className="adm-textarea w-full" rows={4} value={String(values[f.key] ?? "")} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
            ) : (
              <input className="adm-input w-full" value={String(values[f.key] ?? "")} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
            )}
            {f.help && <span className="adm-help mt-1 block">{f.help}</span>}
          </label>
        )
      )}
      <button type="button" className="adm-btn-primary" disabled={pending} onClick={save}>
        {pending ? "Sparar…" : "Spara"}
      </button>
    </div>
  );
}

/** Test send: only to the approved test addresses from the settings. */
export function TestSendForm({ templateKey, recipients, version = "draft" }: { templateKey: string; recipients: string[]; version?: "draft" | "live" }) {
  const [to, setTo] = useState(recipients[0] ?? "");
  const [pending, start] = useTransition();
  if (!recipients.length) return <p className="text-[13px] text-gray-600">Lägg till en testadress under Inställningar för att skicka testmejl.</p>;
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <select className="adm-select w-full" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Testadress">
        {recipients.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="adm-btn whitespace-nowrap"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await sendTemplateTest(templateKey, to, version);
            if (!r.ok) toast(r.error, { error: true });
            else toast(r.message ?? "Testmejl skickat");
          })
        }
      >
        {pending ? "Skickar…" : "Skicka testmejl"}
      </button>
    </div>
  );
}
