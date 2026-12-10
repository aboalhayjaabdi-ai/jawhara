"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { approveAiDraft, rejectAiDraft, rewriteAiDraft } from "@/app/admin/(authenticated)/email/actions";
import { CATEGORY_LABEL, SENTIMENT_LABEL } from "./labels";

export type DraftView = {
  id: string;
  status: string;
  category: string | null;
  sentiment: string | null;
  confidence: number | null;
  reply_text: string;
  internal_summary: string | null;
  reasons: Array<{ key: string; label: string }>;
  missing_info: string[];
  identity_verified: boolean;
  cost_usd: number;
  estimated_cost_usd: number;
  model: string | null;
  customerEmail: string;
};

const QUICK = ["Kortare", "Mer personligt", "Mer formellt", "Svara på engelska"];

/** An AI draft: edit, rewrite with AI, approve and send, or reject. Nothing is sent without a click. */
export function DraftEditor({ draft, compact = false }: { draft: DraftView; compact?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(draft.reply_text);
  const [instruction, setInstruction] = useState("");
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const failed = draft.status === "failed";
  const editable = ["pending_approval", "manual_only", "failed"].includes(draft.status);

  async function approve() {
    const ok = await confirmAction({ title: "Skicka svaret?", message: `Svaret skickas till ${draft.customerEmail} från supportadressen och hamnar i kundens tråd.`, confirmLabel: "Skicka" });
    if (!ok) return;
    setBusy("approve");
    start(async () => {
      const r = await approveAiDraft(draft.id, text);
      setBusy(null);
      if (!r.ok) return void toast(r.error, { error: true });
      toast("Svaret skickades");
      router.refresh();
    });
  }
  async function reject() {
    const ok = await confirmAction({ title: "Avvisa AI-utkastet?", message: "Utkastet sparas i historiken men skickas inte. Du kan svara manuellt i stället.", confirmLabel: "Avvisa", destructive: true });
    if (!ok) return;
    setBusy("reject");
    start(async () => {
      const r = await rejectAiDraft(draft.id);
      setBusy(null);
      if (!r.ok) return void toast(r.error, { error: true });
      toast("Utkastet avvisades");
      router.refresh();
    });
  }
  function rewrite(instr: string) {
    setBusy("rewrite");
    start(async () => {
      const r = await rewriteAiDraft(draft.id, text, instr);
      setBusy(null);
      if (!r.ok) return void toast(r.error, { error: true });
      if (r.data?.text) setText(r.data.text);
      setInstruction("");
      toast("Utkastet skrevs om");
    });
  }

  const visibleReasons = draft.reasons.filter((r) => r.key !== "mode_approval");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="adm-badge adm-badge-info">AI-utkast</span>
        {draft.category && <span className="adm-badge">{CATEGORY_LABEL[draft.category] ?? draft.category}</span>}
        {draft.sentiment && <span className={`adm-badge ${draft.sentiment === "very_negative" ? "adm-badge-critical" : draft.sentiment === "negative" ? "adm-badge-warning" : ""}`}>{SENTIMENT_LABEL[draft.sentiment] ?? draft.sentiment}</span>}
        {draft.confidence != null && <span className="adm-badge">Säkerhet {Math.round(Number(draft.confidence) * 100)} %</span>}
        <span className={`adm-badge ${draft.identity_verified ? "adm-badge-success" : "adm-badge-warning"}`}>{draft.identity_verified ? "Identitet verifierad" : "Identitet ej verifierad"}</span>
      </div>
      {draft.internal_summary && <p className="text-[13px] text-gray-700">{draft.internal_summary}</p>}
      {(visibleReasons.length > 0 || draft.reasons.some((r) => r.key === "mode_approval")) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <div className="font-semibold">Därför krävs godkännande</div>
          <ul className="mt-1 list-disc pl-4">
            {(visibleReasons.length ? visibleReasons : draft.reasons).map((r) => (
              <li key={r.key}>{r.label}</li>
            ))}
          </ul>
        </div>
      )}
      {draft.missing_info.length > 0 && (
        <div className="text-xs text-gray-700">
          <span className="font-semibold">Saknas: </span>
          {draft.missing_info.join(", ")}
        </div>
      )}
      {failed && !text ? (
        <p className="text-[13px] text-red-700">{draft.internal_summary}</p>
      ) : (
        <label className="block">
          <span className="sr-only">Svar</span>
          <textarea className="adm-textarea w-full text-[14px] leading-6" rows={compact ? 6 : 9} value={text} onChange={(e) => setText(e.target.value)} disabled={!editable || pending} />
        </label>
      )}
      {editable && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map((q) => (
              <button key={q} type="button" className="adm-btn adm-btn-sm" disabled={pending} onClick={() => rewrite(q)}>
                {q}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input className="adm-input w-full" placeholder="Egen instruktion till AI, t.ex. ”nämn att vi har skickat ärendet vidare”" value={instruction} onChange={(e) => setInstruction(e.target.value)} disabled={pending} maxLength={500} />
            <button type="button" className="adm-btn whitespace-nowrap" disabled={pending || !instruction.trim()} onClick={() => rewrite(instruction)}>
              {busy === "rewrite" ? "Skriver om…" : "Skriv om med AI"}
            </button>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="adm-btn" disabled={pending} onClick={reject}>
              {busy === "reject" ? "Avvisar…" : "Avvisa"}
            </button>
            <button type="button" className="adm-btn-primary" disabled={pending || text.trim().length < 2} onClick={approve}>
              {busy === "approve" ? "Skickar…" : "Godkänn och skicka"}
            </button>
          </div>
        </>
      )}
      <div className="text-[11px] text-gray-500">
        {draft.model ?? "AI"} · faktisk kostnad ${Number(draft.cost_usd ?? 0).toFixed(4)} · uppskattad ${Number(draft.estimated_cost_usd ?? 0).toFixed(4)}
      </div>
    </div>
  );
}
