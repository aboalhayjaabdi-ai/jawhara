"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateEmailTemplateDraft, publishEmailTemplate, discardEmailTemplateDraft, sendTestEmail } from "@/app/admin/(authenticated)/email-templates/actions";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import type { EmailTemplateContent } from "@/lib/email/templates";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";

function formatDate(iso: string | null) {
  if (!iso) return "Aldrig publicerad";
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

export function EmailTemplateEditor({
  id,
  draft,
  hasUnpublishedChanges,
  publishedAt,
}: {
  id: string;
  draft: EmailTemplateContent;
  hasUnpublishedChanges: boolean;
  publishedAt: string | null;
}) {
  const router = useRouter();
  const [subject, setSubject] = useState(draft.subject);
  const [heading, setHeading] = useState(draft.heading);
  const [introHtml, setIntroHtml] = useState(draft.introHtml);
  const [outroHtml, setOutroHtml] = useState(draft.outroHtml ?? "");
  const [previewVersion, setPreviewVersion] = useState<"draft" | "live">("draft");
  const [previewKey, setPreviewKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSaveDraft() {
    setError(null);
    startTransition(async () => {
      const result = await updateEmailTemplateDraft(id, { subject, heading, introHtml, outroHtml });
      if (result.ok) {
        toast("Utkast sparat");
        setPreviewKey((k) => k + 1);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  async function handlePublish() {
    setError(null);
    const ok = await confirmAction({ title: "Publicera mallen?", message: "Alla kundmejl av den här typen skickas med den nya texten från och med nu.", confirmLabel: "Publicera" });
    if (!ok) return;
    startTransition(async () => {
      const saveResult = await updateEmailTemplateDraft(id, { subject, heading, introHtml, outroHtml });
      if (!saveResult.ok) {
        setError(saveResult.error);
        return;
      }
      const result = await publishEmailTemplate(id);
      if (result.ok) {
        toast("Publicerat. Riktiga kundmejl använder nu denna version");
        setPreviewKey((k) => k + 1);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  async function handleDiscard() {
    setError(null);
    const ok = await confirmAction({ title: "Återställ utkastet?", message: "Dina opublicerade ändringar tas bort och utkastet blir likadant som den publicerade versionen.", confirmLabel: "Återställ", destructive: true });
    if (!ok) return;
    startTransition(async () => {
      const result = await discardEmailTemplateDraft(id);
      if (result.ok) {
        toast("Utkastet återställdes");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function handleSendTest() {
    setError(null);
    startTransition(async () => {
      const saveResult = await updateEmailTemplateDraft(id, { subject, heading, introHtml, outroHtml });
      if (!saveResult.ok) {
        setError(saveResult.error);
        return;
      }
      const result = await sendTestEmail(id);
      if (result.ok) {
        toast("Testmejl skickat till din egen e-postadress");
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
          {hasUnpublishedChanges ? <span className="adm-badge adm-badge-warning">Opublicerade ändringar</span> : <span className="adm-badge adm-badge-success">Publicerad</span>}
          <span>Senast publicerad: {formatDate(publishedAt)}</span>
        </div>
        <div className="adm-card adm-card-pad space-y-4">

        <div>
          <label className="adm-label">Ämnesrad</label>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className="adm-input w-full" />
          <p className="mt-1 text-xs text-gray-400">Måste innehålla platshållaren {"{{orderNumber}}"}, som ersätts med det riktiga ordernumret.</p>
        </div>

        <div>
          <label className="adm-label">Rubrik i mejlet</label>
          <input value={heading} onChange={(e) => setHeading(e.target.value)} className="adm-input w-full" />
        </div>

        <div>
          <label className="adm-label">Inledningstext</label>
          <RichTextEditor value={introHtml} onChange={setIntroHtml} />
        </div>

        <div>
          <label className="adm-label">Avslutningstext (valfri)</label>
          <RichTextEditor value={outroHtml} onChange={setOutroHtml} />
        </div>

        <p className="text-xs text-gray-400">
          Ordernummer, radposter, summor, leveransadress och spårningsinformation är alltid riktiga uppgifter från beställningen
          och redigeras inte här.
        </p>
        </div>

        {error && (
          <div role="alert" className="adm-banner adm-banner-critical">
            {error}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleSaveDraft} disabled={isPending} className="adm-btn">
            Spara utkast
          </button>
          <button
            type="button"
            onClick={handlePublish}
            disabled={isPending}
            className="adm-btn-primary"
          >
            Publicera
          </button>
          <button type="button" onClick={handleDiscard} disabled={isPending} className="adm-btn">
            Återställ utkast
          </button>
          <button type="button" onClick={handleSendTest} disabled={isPending} className="adm-btn">
            {isPending ? "Skickar…" : "Skicka testmejl till mig"}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="adm-card-title">Förhandsgranskning (exempeldata)</span>
          <div className="flex gap-0.5 rounded-lg bg-gray-100 p-0.5 text-xs font-medium" role="group" aria-label="Version att förhandsgranska">
            <button
              type="button"
              onClick={() => setPreviewVersion("draft")}
              aria-pressed={previewVersion === "draft"}
              className={`rounded-md px-2.5 py-1 ${previewVersion === "draft" ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
            >
              Utkast
            </button>
            <button
              type="button"
              onClick={() => setPreviewVersion("live")}
              aria-pressed={previewVersion === "live"}
              className={`rounded-md px-2.5 py-1 ${previewVersion === "live" ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
            >
              Publicerad
            </button>
          </div>
        </div>
        <iframe
          key={`${previewVersion}-${previewKey}`}
          src={`/api/admin/email-templates/${id}/preview?version=${previewVersion}`}
          className="adm-card h-[520px] w-full bg-white sm:h-[640px]"
          title="Förhandsgranskning av e-postmall"
        />
      </div>
    </div>
  );
}
