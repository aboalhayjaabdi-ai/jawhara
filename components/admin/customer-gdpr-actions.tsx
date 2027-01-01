"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anonymizeCustomerAction, deleteCustomerAction } from "@/app/admin/(authenticated)/customers/[id]/actions/gdpr";
import { Card } from "./ui";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";
import { IconDownload } from "./icons";

/**
 * GDPR tools: data export, anonymisation and (for customers without orders) permanent deletion.
 * Both destructive actions require typing the customer's name in a confirmation dialog.
 */
export function CustomerGdprActions({ customerId, customerLabel, hasOrders }: { customerId: string; customerLabel: string; hasOrders: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"none" | "anonymize" | "delete">("none");
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function open(next: "anonymize" | "delete") {
    setConfirmText("");
    setError(null);
    setMode(next);
  }

  function runAnonymize() {
    setError(null);
    startTransition(async () => {
      const result = await anonymizeCustomerAction(customerId, true);
      if (result.ok) {
        setMode("none");
        toast(result.restricted ? "Personuppgifterna anonymiserades. Orderhistoriken bevarades för bokföringen." : "Kunden anonymiserades", { duration: 6000 });
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function runDelete() {
    setError(null);
    startTransition(async () => {
      const result = await deleteCustomerAction(customerId, true);
      if (result.ok) {
        toast("Kunden raderades");
        router.push("/admin/customers");
      } else {
        setError(result.error);
        if (result.needsAnonymize) setMode("anonymize");
      }
    });
  }

  const confirmed = confirmText.trim() === customerLabel.trim();

  return (
    <Card title="Personuppgifter (GDPR)" bodyClassName="space-y-3 text-[13px]">
      <p className="text-gray-600">
        Exportera, anonymisera eller radera kundens personuppgifter.
        {hasOrders && " Kunden har orderhistorik som måste sparas för bokföringen, så radering är inte möjlig – använd Anonymisera."}
      </p>
      <div className="flex flex-wrap gap-2">
        <a href={`/api/admin/customers/${customerId}/export-data`} className="adm-btn adm-btn-sm">
          <IconDownload size={14} />
          Exportera data
        </a>
        <button type="button" onClick={() => open("anonymize")} className="adm-btn adm-btn-sm">
          Anonymisera…
        </button>
        {!hasOrders && (
          <button type="button" onClick={() => open("delete")} className="adm-btn adm-btn-sm text-[#c70a24]">
            Radera…
          </button>
        )}
      </div>

      <Dialog
        open={mode !== "none"}
        onClose={() => !isPending && setMode("none")}
        role="alertdialog"
        title={mode === "delete" ? "Radera kunden permanent?" : "Anonymisera kunden?"}
        footer={
          <>
            <button type="button" onClick={() => setMode("none")} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={mode === "anonymize" ? runAnonymize : runDelete} disabled={isPending || !confirmed} className="adm-btn-critical">
              {isPending ? "Bearbetar…" : mode === "anonymize" ? "Anonymisera permanent" : "Radera permanent"}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[13px] text-gray-700">
          <p>
            {mode === "delete"
              ? "Kunden och alla adresser raderas. Det går inte att ångra."
              : "Namn, e-post, telefon och adresser ersätts permanent. Ordrar och belopp finns kvar för bokföringen. Det går inte att ångra."}
          </p>
          <label className="block">
            <span className="adm-label">
              Skriv <strong className="font-semibold text-gray-900">{customerLabel}</strong> för att bekräfta
            </span>
            <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" className="adm-input w-full" />
          </label>
          {error && (
            <div role="alert" className="rounded-lg bg-[#fee9e8] px-3 py-2 text-[#8e0b21]">
              {error}
            </div>
          )}
        </div>
      </Dialog>
    </Card>
  );
}
