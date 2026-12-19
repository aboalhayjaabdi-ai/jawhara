"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { saveTemplate, publishTemplateAction, resetTemplateAction, discardTemplateAction } from "@/app/admin/(authenticated)/email/actions";
import { TestSendForm } from "./automation-client";

type Content = { subject: string; preheader: string; heading: string; introHtml: string; outroHtml: string; buttonLabel: string };

/** Stored HTML -> editable text: paragraphs become blank-line separated, <br> a line break. */
export function htmlToEditable(html: string): string {
  return html
    .replace(/\r\n/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<\/?p[^>]*>/gi, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
}

/** Editable text -> HTML: blank lines separate paragraphs. <strong>, <em> and <a> are kept as typed. */
export function editableToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&(?![a-z#0-9]+;)/gi, "&amp;");
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br/>")}</p>`)
    .join("");
}

export function TemplateEditor({
  templateKey,
  draft,
  hasDraftChanges,
  differsFromDefault,
  variables,
  hasButton,
  testRecipients,
}: {
  templateKey: string;
  draft: Content;
  hasDraftChanges: boolean;
  differsFromDefault: boolean;
  variables: string[];
  hasButton: boolean;
  testRecipients: string[];
}) {
  const router = useRouter();
  const [c, setC] = useState({ ...draft, introHtml: htmlToEditable(draft.introHtml), outroHtml: htmlToEditable(draft.outroHtml) });
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState<"desktop" | "mobile" | "text">("desktop");
  const [version, setVersion] = useState<"draft" | "live">("draft");
  const [reload, setReload] = useState(0);
  const [pending, start] = useTransition();

  const set = (k: keyof Content) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setC({ ...c, [k]: e.target.value });
    setDirty(true);
  };
  const payload = (): Content => ({ ...c, introHtml: editableToHtml(c.introHtml), outroHtml: editableToHtml(c.outroHtml) });

  function save(then?: () => void) {
    start(async () => {
      const r = await saveTemplate(templateKey, payload());
      if (!r.ok) return void toast(r.error, { error: true });
      setDirty(false);
      setVersion("draft");
      setReload((n) => n + 1);
      toast("Utkastet sparades");
      router.refresh();
      then?.();
    });
  }
  async function publish() {
    if (!(await confirmAction({ title: "Publicera mallen?", message: "Alla mejl som skickas med den här mallen från och med nu använder den nya texten.", confirmLabel: "Publicera" }))) return;
    const doPublish = () =>
      start(async () => {
        const r = await publishTemplateAction(templateKey);
        if (!r.ok) return void toast(r.error, { error: true });
        toast("Mallen publicerades");
        setReload((n) => n + 1);
        router.refresh();
      });
    if (dirty) save(doPublish);
    else doPublish();
  }
  async function reset() {
    if (!(await confirmAction({ title: "Återställ till original?", message: "Utkastet ersätts med standardtexten. Den publicerade versionen ändras inte förrän du publicerar.", confirmLabel: "Återställ", destructive: true }))) return;
    start(async () => {
      const r = await resetTemplateAction(templateKey);
      if (!r.ok) return void toast(r.error, { error: true });
      toast("Utkastet återställdes. Ladda om sidan för att se texten.");
      router.refresh();
      window.location.reload();
    });
  }
  async function discard() {
    if (!(await confirmAction({ title: "Kasta utkastet?", message: "Utkastet ersätts med den publicerade versionen.", confirmLabel: "Kasta utkast", destructive: true }))) return;
    start(async () => {
      const r = await discardTemplateAction(templateKey);
      if (!r.ok) return void toast(r.error, { error: true });
      window.location.reload();
    });
  }

  const previewSrc = `/api/admin/email/preview?key=${encodeURIComponent(templateKey)}&version=${version}${view === "text" ? "&format=text" : ""}&r=${reload}`;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <section className="adm-card adm-card-pad space-y-3">
          <label className="block">
            <span className="adm-label">Ämnesrad</span>
            <input className="adm-input w-full" value={c.subject} onChange={set("subject")} maxLength={200} />
          </label>
          <label className="block">
            <span className="adm-label">Förhandstext</span>
            <input className="adm-input w-full" value={c.preheader} onChange={set("preheader")} maxLength={200} />
            <span className="adm-help mt-1 block">Visas efter ämnesraden i inkorgen.</span>
          </label>
          <label className="block">
            <span className="adm-label">Rubrik</span>
            <input className="adm-input w-full" value={c.heading} onChange={set("heading")} maxLength={200} />
          </label>
          <label className="block">
            <span className="adm-label">Text före innehållet</span>
            <textarea className="adm-textarea w-full leading-6" rows={7} value={c.introHtml} onChange={set("introHtml")} />
          </label>
          <label className="block">
            <span className="adm-label">Text efter innehållet</span>
            <textarea className="adm-textarea w-full leading-6" rows={4} value={c.outroHtml} onChange={set("outroHtml")} />
            <span className="adm-help mt-1 block">Tom rad = nytt stycke. Fetstil: &lt;strong&gt;text&lt;/strong&gt;. Länk: &lt;a href=&quot;https://…&quot;&gt;text&lt;/a&gt;.</span>
          </label>
          {hasButton && (
            <label className="block">
              <span className="adm-label">Knapptext</span>
              <input className="adm-input w-full" value={c.buttonLabel} onChange={set("buttonLabel")} maxLength={60} />
              <span className="adm-help mt-1 block">Knappen visas bara när det finns en giltig länk (t.ex. spårningssidan).</span>
            </label>
          )}
          <div>
            <span className="adm-label">Variabler</span>
            <div className="flex flex-wrap gap-1.5">
              {variables.map((v) => (
                <button
                  key={v}
                  type="button"
                  className="adm-badge cursor-pointer font-mono"
                  title="Kopiera"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`{{${v}}}`);
                    toast(`{{${v}}} kopierad`);
                  }}
                >
                  {`{{${v}}}`}
                </button>
              ))}
            </div>
            <span className="adm-help mt-1 block">Saknas ett värde tas variabeln bort. Reservtext: {"{{firstName|där}}"}.</span>
          </div>
        </section>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="adm-btn" disabled={pending || !dirty} onClick={() => save()}>
            Spara utkast
          </button>
          <button type="button" className="adm-btn-primary" disabled={pending || (!dirty && !hasDraftChanges)} onClick={publish}>
            Publicera
          </button>
          {hasDraftChanges && (
            <button type="button" className="adm-btn" disabled={pending} onClick={discard}>
              Kasta utkast
            </button>
          )}
          {differsFromDefault && (
            <button type="button" className="adm-btn" disabled={pending} onClick={reset}>
              Återställ till original
            </button>
          )}
        </div>
        <section className="adm-card adm-card-pad space-y-2">
          <h2 className="adm-card-title">Testmejl</h2>
          <p className="text-xs text-gray-600">Skickar det sparade utkastet med exempeldata till en godkänd testadress.</p>
          <TestSendForm templateKey={templateKey} recipients={testRecipients} version="draft" />
        </section>
      </div>
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-lg shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)]">
            {(["desktop", "mobile", "text"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} className={`px-3 py-1.5 text-[13px] ${view === v ? "bg-[#303030] text-white" : "bg-white text-gray-700"}`}>
                {v === "desktop" ? "Dator" : v === "mobile" ? "Mobil" : "Text"}
              </button>
            ))}
          </div>
          <select className="adm-select w-auto" value={version} onChange={(e) => setVersion(e.target.value as any)} aria-label="Version">
            <option value="draft">Utkast</option>
            <option value="live">Publicerad</option>
          </select>
          {dirty && <span className="text-xs text-amber-700">Osparade ändringar syns efter Spara utkast</span>}
        </div>
        <div className="adm-card overflow-hidden bg-gray-100 p-2 sm:p-4">
          <iframe
            key={previewSrc}
            title="Förhandsvisning"
            src={previewSrc}
            sandbox=""
            className="mx-auto block h-[70vh] min-h-[480px] w-full rounded bg-white"
            style={{ maxWidth: view === "mobile" ? 375 : 680 }}
          />
        </div>
      </div>
    </div>
  );
}
