"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import {
  addConversationNote,
  deleteConversationNote,
  linkConversationOrder,
  requestAiDraft,
  sendManualReply,
  setConversationFlags,
  setConversationStatus,
  createCaseAction,
  setCaseStatusAction,
  sendCaseMessageAction,
} from "@/app/admin/(authenticated)/email/actions";
import { PRIORITY_LABEL, STATUS_LABEL } from "./labels";

type R = { ok: boolean; error?: string; message?: string };

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<R>, done?: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast(r.error ?? "Något gick fel", { error: true });
      const msg = r.message ?? done;
      if (msg) toast(msg);
      after?.();
      router.refresh();
    });
  return { pending, run };
}

export function ConversationActions({ id, status, priority, isRead, archived }: { id: string; status: string; priority: string; isRead: boolean; archived: boolean }) {
  const { pending, run } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="conv-status">
        Status
      </label>
      <select id="conv-status" className="adm-select w-auto" value={status} disabled={pending} onChange={(e) => run(() => setConversationStatus(id, e.target.value as any), `Status: ${STATUS_LABEL[e.target.value]}`)}>
        {Object.entries(STATUS_LABEL).map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="conv-priority">
        Prioritet
      </label>
      <select id="conv-priority" className="adm-select w-auto" value={priority} disabled={pending} onChange={(e) => run(() => setConversationFlags([id], { priority: e.target.value }), `Prioritet: ${PRIORITY_LABEL[e.target.value]}`)}>
        {Object.entries(PRIORITY_LABEL).map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <button type="button" className="adm-btn" disabled={pending} onClick={() => run(() => setConversationFlags([id], { is_read: !isRead }), isRead ? "Markerad som oläst" : "Markerad som läst")}>
        {isRead ? "Markera oläst" : "Markera läst"}
      </button>
      <button type="button" className="adm-btn" disabled={pending} onClick={() => run(() => setConversationFlags([id], { archived: !archived }), archived ? "Återställd från arkivet" : "Arkiverad")}>
        {archived ? "Återställ" : "Arkivera"}
      </button>
    </div>
  );
}

export function ReplyComposer({ conversationId, customerEmail, hasPendingDraft, aiAvailable }: { conversationId: string; customerEmail: string; hasPendingDraft: boolean; aiAvailable: boolean }) {
  const { pending, run } = useRun();
  const [text, setText] = useState("");
  async function send(close: boolean) {
    const ok = await confirmAction({
      title: close ? "Skicka och avsluta?" : "Skicka svaret?",
      message: `Svaret skickas till ${customerEmail}.${hasPendingDraft ? " AI-utkastet i tråden ersätts av ditt svar." : ""}`,
      confirmLabel: "Skicka",
    });
    if (!ok) return;
    run(() => sendManualReply(conversationId, text, close), "Svaret skickades", () => setText(""));
  }
  return (
    <div className="space-y-2">
      <label className="adm-label" htmlFor="reply">
        Svara kunden
      </label>
      <textarea id="reply" className="adm-textarea w-full text-[14px] leading-6" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Skriv ditt svar. Ingen signatur behövs." disabled={pending} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        {aiAvailable && (
          <button type="button" className="adm-btn" disabled={pending} onClick={() => run(() => requestAiDraft(conversationId), "AI-utkast skapat")}>
            {hasPendingDraft ? "Nytt AI-utkast" : "Skapa AI-utkast"}
          </button>
        )}
        <div className="flex flex-col-reverse gap-2 sm:ml-auto sm:flex-row">
          <button type="button" className="adm-btn" disabled={pending || text.trim().length < 2} onClick={() => send(true)}>
            Skicka och avsluta
          </button>
          <button type="button" className="adm-btn-primary" disabled={pending || text.trim().length < 2} onClick={() => send(false)}>
            {pending ? "Skickar…" : "Skicka"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function NotesPanel({ conversationId, notes }: { conversationId: string; notes: Array<{ id: string; body: string; author: string; created_at: string }> }) {
  const { pending, run } = useRun();
  const [text, setText] = useState("");
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">Interna anteckningar syns bara här i admin och skickas aldrig till kunden eller AI:n.</p>
      {notes.map((n) => (
        <div key={n.id} className="rounded-lg bg-amber-50 px-3 py-2">
          <p className="whitespace-pre-wrap break-words text-[13px] text-gray-900">{n.body}</p>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-gray-500">
            <span className="truncate">
              {n.author} · {new Date(n.created_at).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" })}
            </span>
            <button
              type="button"
              className="adm-btn-plain text-[11px]"
              disabled={pending}
              onClick={async () => {
                if (await confirmAction({ title: "Ta bort anteckningen?", confirmLabel: "Ta bort", destructive: true })) run(() => deleteConversationNote(n.id, conversationId), "Anteckningen togs bort");
              }}
            >
              Ta bort
            </button>
          </div>
        </div>
      ))}
      <textarea className="adm-textarea w-full" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Intern anteckning" disabled={pending} aria-label="Ny intern anteckning" />
      <button type="button" className="adm-btn adm-btn-sm" disabled={pending || !text.trim()} onClick={() => run(() => addConversationNote(conversationId, text), "Anteckning sparad", () => setText(""))}>
        Spara anteckning
      </button>
    </div>
  );
}

export function LinkOrderForm({ conversationId }: { conversationId: string }) {
  const { pending, run } = useRun();
  const [n, setN] = useState("");
  return (
    <div className="flex gap-2">
      <input className="adm-input w-full" inputMode="numeric" placeholder="Ordernummer" value={n} onChange={(e) => setN(e.target.value)} aria-label="Koppla ordernummer" />
      <button type="button" className="adm-btn whitespace-nowrap" disabled={pending || !n.trim()} onClick={() => run(() => linkConversationOrder(conversationId, n))}>
        Koppla
      </button>
    </div>
  );
}

const CASE_KINDS = [
  ["return", "Retur"],
  ["exchange", "Byte"],
  ["complaint", "Reklamation"],
] as const;

export function CreateCaseForm({ conversationId, orderId, customerEmail, customerName }: { conversationId: string | null; orderId: string | null; customerEmail: string; customerName: string | null }) {
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"return" | "complaint" | "exchange">("return");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(true);
  if (!open)
    return (
      <button type="button" className="adm-btn adm-btn-sm" onClick={() => setOpen(true)}>
        Skapa retur eller reklamation
      </button>
    );
  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3">
      <select className="adm-select w-full" value={kind} onChange={(e) => setKind(e.target.value as any)} aria-label="Typ av ärende">
        {CASE_KINDS.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <textarea className="adm-textarea w-full" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Orsak (intern)" aria-label="Orsak" />
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="h-4 w-4" />
        Skicka bekräftelse till kunden (om automationen är på)
      </label>
      <div className="flex gap-2">
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => setOpen(false)}>
          Avbryt
        </button>
        <button
          type="button"
          className="adm-btn-primary adm-btn-sm"
          disabled={pending}
          onClick={() =>
            run(
              async () => {
                const r = await createCaseAction({ kind, orderId, conversationId, customerEmail, customerName, reason: reason || null, sendConfirmation: confirm });
                return r.ok ? { ok: true, message: `Ärende ${r.data?.reference} skapat` } : r;
              },
              undefined,
              () => setOpen(false)
            )
          }
        >
          Skapa ärende
        </button>
      </div>
    </div>
  );
}

/** Status changes for one return/complaint case. Decisions are the admin's; the customer e-mail follows. */
export function CaseControls({ caseId, status, statuses }: { caseId: string; status: string; statuses: Record<string, string> }) {
  const { pending, run } = useRun();
  const [next, setNext] = useState(status);
  const [sendEmail, setSendEmail] = useState(true);
  const [refund, setRefund] = useState("");
  const [tracking, setTracking] = useState("");
  const [message, setMessage] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <select className="adm-select w-full" value={next} onChange={(e) => setNext(e.target.value)} aria-label="Ny status">
          {Object.entries(statuses).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="adm-btn whitespace-nowrap"
          disabled={pending || next === status}
          onClick={async () => {
            const ok = await confirmAction({ title: `Ändra status till ”${statuses[next]}”?`, message: sendEmail ? "Kunden får mejlet som hör till statusen, om den automationen är på." : "Inget mejl skickas.", confirmLabel: "Ändra" });
            if (ok)
              run(() => setCaseStatusAction(caseId, next, { refundAmount: refund ? Number(refund.replace(",", ".")) : undefined, replacementTrackingNumber: tracking || undefined }, sendEmail), "Status uppdaterad");
          }}
        >
          Spara
        </button>
      </div>
      {(next === "refund_approved" || next === "refunded" || next === "partially_refunded") && (
        <input className="adm-input w-full" inputMode="decimal" placeholder="Belopp i kr" value={refund} onChange={(e) => setRefund(e.target.value)} aria-label="Belopp" />
      )}
      {next === "replacement_shipped" && <input className="adm-input w-full" placeholder="Spårningsnummer för ersättningen" value={tracking} onChange={(e) => setTracking(e.target.value)} aria-label="Spårningsnummer" />}
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="h-4 w-4" />
        Mejla kunden om ändringen
      </label>
      <details>
        <summary className="cursor-pointer text-[13px] text-gray-700">Be kunden om komplettering</summary>
        <div className="mt-2 space-y-2">
          <textarea className="adm-textarea w-full" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Vad behöver kunden skicka? (t.ex. bilder på skadan)" aria-label="Meddelande" />
          <button type="button" className="adm-btn adm-btn-sm" disabled={pending || message.trim().length < 5} onClick={() => run(() => sendCaseMessageAction(caseId, message), "Meddelandet skickades", () => setMessage(""))}>
            Skicka
          </button>
        </div>
      </details>
    </div>
  );
}
