"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateCollectionHandle } from "@/app/admin/(authenticated)/collections/[id]/actions/core";
import { deleteCollection } from "@/app/admin/(authenticated)/collections/[id]/actions/delete";
import { DiscountImpactWarning } from "@/components/admin/discount-impact-warning";
import type { DiscountImpact } from "@/lib/admin/discount-guard";
import { Card } from "./ui";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

export function CollectionSidebarActions({
  collectionId,
  title,
  handle,
  source,
  productCount,
  discountImpact,
}: {
  collectionId: string;
  title: string;
  handle: string;
  source: "shopify" | "manual";
  productCount: number;
  discountImpact: DiscountImpact;
}) {
  const router = useRouter();
  const [handleValue, setHandleValue] = useState(handle);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [needsHandleConfirm, setNeedsHandleConfirm] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function saveHandle(confirmed = false) {
    setHandleError(null);
    startTransition(async () => {
      const result = await updateCollectionHandle(collectionId, handleValue, confirmed);
      if (result.ok) {
        setNeedsHandleConfirm(false);
        toast("Handle uppdaterad");
        router.refresh();
      }
      else if (result.needsConfirmation) {
        setNeedsHandleConfirm(true);
        setHandleError(result.error);
      } else setHandleError(result.error);
    });
  }

  function confirmDelete() {
    setDeleteError(null);
    startTransition(async () => {
      const result = await deleteCollection(collectionId, deleteConfirmText === title);
      if (result.ok) {
        toast("Kollektionen raderades");
        router.push("/admin/collections");
      }
      else setDeleteError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title="Webbadress" bodyClassName="space-y-2">
        <label className="block">
          <span className="adm-label">Handle</span>
          <div className="flex gap-2">
            <input
              value={handleValue}
              onChange={(e) => {
                setHandleValue(e.target.value);
                setNeedsHandleConfirm(false);
              }}
              autoComplete="off"
              spellCheck={false}
              className="adm-input min-w-0 flex-1"
            />
            <button type="button" onClick={() => saveHandle(false)} disabled={isPending || handleValue.trim() === handle} className="adm-btn flex-shrink-0">
              Spara
            </button>
          </div>
        </label>
        <p className="break-all text-xs text-gray-500">/collections/{handleValue || handle}</p>
        {handleError && <div className="text-xs text-[#c70a24]">{handleError}</div>}
        {needsHandleConfirm && (
          <button type="button" onClick={() => saveHandle(true)} disabled={isPending} className="adm-btn-critical adm-btn-sm">
            Byt ändå
          </button>
        )}
        <p className="text-xs text-gray-500">Källa: {source === "shopify" ? "Importerad från Shopify" : "Skapad manuellt"}</p>
      </Card>

      {discountImpact.length > 0 && <DiscountImpactWarning impact={discountImpact} />}

      <Card title="Radera kollektion" bodyClassName="space-y-3 text-[13px]">
        <p className="text-gray-600">
          {productCount} {productCount === 1 ? "produkt" : "produkter"} tappar kopplingen till kollektionen. Produkterna i sig raderas inte.
        </p>
        <button type="button" onClick={() => (setDeleteConfirmText(""), setDeleteError(null), setShowDelete(true))} className="adm-btn adm-btn-sm text-[#c70a24]">
          Radera kollektion…
        </button>
      </Card>

      <Dialog
        open={showDelete}
        onClose={() => !isPending && setShowDelete(false)}
        role="alertdialog"
        title="Radera kollektionen permanent?"
        footer={
          <>
            <button type="button" onClick={() => setShowDelete(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={confirmDelete} disabled={isPending || deleteConfirmText !== title} className="adm-btn-critical">
              {isPending ? "Raderar…" : "Radera permanent"}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[13px] text-gray-700">
          <p>Kollektionen och dess sida i webbutiken tas bort. Det går inte att ångra.</p>
          <label className="block">
            <span className="adm-label">
              Skriv <strong className="font-semibold text-gray-900">{title}</strong> för att bekräfta
            </span>
            <input value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} autoComplete="off" className="adm-input w-full" />
          </label>
          {deleteError && (
            <div role="alert" className="rounded-lg bg-[#fee9e8] px-3 py-2 text-[#8e0b21]">
              {deleteError}
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
