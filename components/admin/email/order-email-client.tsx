"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { sendOrderMessage, sendOrderTemplate } from "@/app/admin/(authenticated)/email/actions";

export type OrderTemplateOption = { key: string; name: string; needsMessage: boolean };

/**
 * "Skicka mejl" on the order page: a saved template (rendered with the order's real data by the
 * normal worker, so the same checks and logging apply) or a free-text message that starts or
 * continues the customer's thread in the inbox.
 */
export function OrderEmailSender({ orderId, to, templates, conversationId }: { orderId: string; to: string; templates: OrderTemplateOption[]; conversationId: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"closed" | "template" | "message">("closed");
  const [key, setKey] = useState(templates[0]?.key ?? "");
  const [note, setNote] = useState("");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const current = templates.find((t) => t.key === key);

  if (mode === "closed")
    return (
      <div className="flex flex-wrap gap-2">
        {templates.length > 0 && (
          <button type="button" className="adm-btn adm-btn-sm" onClick={() => setMode("template")}>
            Skicka mall
          </button>
        )}
        <button type="button" className="adm-btn adm-btn-sm" onClick={() => setMode("message")}>
          Skriv meddelande
        </button>
        {conversationId && (
          <Link href={`/admin/email/inkorg/${conversationId}`} className="adm-btn adm-btn-sm">
            Öppna tråden
          </Link>
        )}
      </div>
    );

  const cancel = (
    <button type="button" className="adm-btn adm-btn-sm" onClick={() => setMode("closed")} disabled={pending}>
      Avbryt
    </button>
  );

  if (mode === "template")
    return (
      <div className="space-y-2 rounded-lg border border-gray-200 p-3">
        <label className="adm-label" htmlFor="order-email-template">
          Mall
        </label>
        <select id="order-email-template" className="adm-select w-full" value={key} onChange={(e) => setKey(e.target.value)}>
          {templates.map((t) => (
            <option key={t.key} value={t.key}>
              {t.name}
            </option>
          ))}
        </select>
        {current?.needsMessage && (
          <>
            <label className="adm-label" htmlFor="order-email-note">
              Meddelande till kunden
            </label>
            <textarea id="order-email-note" className="adm-textarea w-full" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} />
          </>
        )}
        <p className="adm-help">Mejlet fylls med orderns riktiga uppgifter och skickas till {to}. Det loggas i historiken nedan.</p>
        <div className="flex flex-wrap gap-2">
          {cancel}
          <Link href={`/admin/email/mallar/${key}`} className="adm-btn adm-btn-sm" target="_blank">
            Visa mallen
          </Link>
          <button
            type="button"
            className="adm-btn-primary adm-btn-sm"
            disabled={pending || !key || (current?.needsMessage && note.trim().length < 5)}
            onClick={async () => {
              if (!(await confirmAction({ title: `Skicka ”${current?.name}”?`, message: `Mejlet skickas till ${to}.`, confirmLabel: "Skicka" }))) return;
              start(async () => {
                const r = await sendOrderTemplate(orderId, key, note);
                if (!r.ok) return void toast(r.error ?? "Kunde inte skicka", { error: true });
                toast(r.message ?? "Skickat");
                setMode("closed");
                setNote("");
                router.refresh();
              });
            }}
          >
            {pending ? "Skickar…" : "Skicka"}
          </button>
        </div>
      </div>
    );

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3">
      <label className="adm-label" htmlFor="order-email-subject">
        Ämne
      </label>
      <input id="order-email-subject" className="adm-input w-full" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} placeholder="Lämna tomt för ”Din beställning #…”" />
      <label className="adm-label" htmlFor="order-email-text">
        Meddelande
      </label>
      <textarea id="order-email-text" className="adm-textarea w-full" rows={6} value={text} onChange={(e) => setText(e.target.value)} maxLength={10000} />
      <p className="adm-help">Skickas till {to} i kundens tråd i inkorgen, så att svaret hamnar på rätt ställe. Vill du ha ett AI-utkast: öppna tråden och välj ”Skapa AI-utkast”.</p>
      <div className="flex flex-wrap gap-2">
        {cancel}
        <button
          type="button"
          className="adm-btn-primary adm-btn-sm"
          disabled={pending || text.trim().length < 5}
          onClick={async () => {
            if (!(await confirmAction({ title: "Skicka meddelandet?", message: `Meddelandet skickas till ${to}.`, confirmLabel: "Skicka" }))) return;
            start(async () => {
              const r = await sendOrderMessage(orderId, subject, text);
              if (!r.ok) return void toast(r.error ?? "Kunde inte skicka", { error: true });
              toast("Meddelandet skickades");
              setMode("closed");
              setSubject("");
              setText("");
              router.refresh();
            });
          }}
        >
          {pending ? "Skickar…" : "Skicka"}
        </button>
      </div>
    </div>
  );
}
