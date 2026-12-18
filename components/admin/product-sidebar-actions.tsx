"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setProductStatus, updateProductHandle } from "@/app/admin/(authenticated)/products/[id]/actions/core";
import { duplicateProduct } from "@/app/admin/(authenticated)/products/[id]/actions/duplicate";
import { deleteProduct } from "@/app/admin/(authenticated)/products/[id]/actions/delete";
import { DiscountImpactWarning } from "@/components/admin/discount-impact-warning";
import type { DiscountImpact } from "@/lib/admin/discount-guard";
import { Card } from "@/components/admin/ui";
import { Dialog } from "@/components/admin/dialog";
import { toast } from "@/components/admin/confirm-dialog";
import { IconCopy } from "@/components/admin/icons";

const STATUS_LABEL: Record<string, string> = { active: "Aktiv", draft: "Utkast", archived: "Arkiverad" };

export function ProductSidebarActions({
  productId,
  title,
  handle,
  status,
  source,
  reviewCount,
  orderItemCount,
  discountImpact,
}: {
  productId: string;
  title: string;
  handle: string;
  status: string;
  source: "shopify" | "manual";
  reviewCount: number;
  orderItemCount: number;
  discountImpact: DiscountImpact;
}) {
  const router = useRouter();
  const [currentStatus, setCurrentStatus] = useState(status);
  const [handleValue, setHandleValue] = useState(handle);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [needsHandleConfirm, setNeedsHandleConfirm] = useState(false);
  const [copyImages, setCopyImages] = useState(true);
  const [copyQuantities, setCopyQuantities] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function changeStatus(next: "active" | "draft" | "archived") {
    const previous = currentStatus;
    setCurrentStatus(next);
    startTransition(async () => {
      const result = await setProductStatus(productId, next);
      if (result.ok) {
        toast(`Status: ${STATUS_LABEL[next]}`);
        router.refresh();
      } else {
        setCurrentStatus(previous);
        toast(result.error, { error: true });
      }
    });
  }

  function saveHandle(confirmed = false) {
    setHandleError(null);
    startTransition(async () => {
      const result = await updateProductHandle(productId, handleValue, confirmed);
      if (result.ok) {
        setNeedsHandleConfirm(false);
        toast("Handle uppdaterad");
        router.refresh();
      } else if (result.needsConfirmation) {
        setNeedsHandleConfirm(true);
        setHandleError(result.error);
      } else {
        setHandleError(result.error);
      }
    });
  }

  function duplicate() {
    startTransition(async () => {
      const result = await duplicateProduct(productId, { copyImages, copyQuantities });
      if (result.ok) {
        toast("Produkten duplicerades");
        router.push(`/admin/products/${result.newProductId}`);
      } else {
        toast(result.error, { error: true });
      }
    });
  }

  function confirmDelete() {
    setDeleteError(null);
    startTransition(async () => {
      const result = await deleteProduct(productId, deleteConfirmText === title);
      if (result.ok) {
        toast("Produkten raderades");
        router.push("/admin/products");
      } else setDeleteError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title="Status" bodyClassName="space-y-2">
        <select
          aria-label="Produktstatus"
          value={currentStatus}
          onChange={(e) => changeStatus(e.target.value as "active" | "draft" | "archived")}
          disabled={isPending}
          className="adm-select w-full"
        >
          <option value="active">Aktiv</option>
          <option value="draft">Utkast</option>
          <option value="archived">Arkiverad</option>
        </select>
        <p className="text-xs text-gray-500">
          {currentStatus === "active" ? "Visas i webbutiken." : currentStatus === "draft" ? "Dold i webbutiken tills den aktiveras." : "Dold i webbutiken och i standardlistan."}
        </p>
      </Card>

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
        <p className="break-all text-xs text-gray-500">/products/{handleValue || handle}</p>
        {handleError && <div className="text-xs text-[#c70a24]">{handleError}</div>}
        {needsHandleConfirm && (
          <button type="button" onClick={() => saveHandle(true)} disabled={isPending} className="adm-btn-critical adm-btn-sm">
            Byt ändå
          </button>
        )}
        <p className="text-xs text-gray-500">Källa: {source === "shopify" ? "Importerad från Shopify" : "Skapad manuellt"}</p>
      </Card>

      {discountImpact.length > 0 && <DiscountImpactWarning impact={discountImpact} />}

      <Card title="Duplicera" bodyClassName="space-y-1">
        <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
          <input type="checkbox" checked={copyImages} onChange={(e) => setCopyImages(e.target.checked)} className="h-4 w-4" /> Kopiera bilder
        </label>
        <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
          <input type="checkbox" checked={copyQuantities} onChange={(e) => setCopyQuantities(e.target.checked)} className="h-4 w-4" /> Kopiera lagerantal
        </label>
        <div className="pt-2">
          <button type="button" onClick={duplicate} disabled={isPending} className="adm-btn">
            <IconCopy className="h-4 w-4" />
            Duplicera produkt
          </button>
        </div>
      </Card>

      <Card title="Radera produkt" bodyClassName="space-y-3 text-[13px]">
        <p className="text-gray-600">
          {reviewCount > 0 && `${reviewCount} ${reviewCount === 1 ? "recension raderas" : "recensioner raderas"} samtidigt. `}
          {orderItemCount > 0 && `${orderItemCount} ${orderItemCount === 1 ? "orderrad behåller" : "orderrader behåller"} sitt historiska pris men tappar kopplingen till produkten. `}
          Överväg att arkivera i stället.
        </p>
        <button type="button" onClick={() => (setDeleteConfirmText(""), setDeleteError(null), setShowDelete(true))} className="adm-btn adm-btn-sm text-[#c70a24]">
          Radera produkt…
        </button>
      </Card>

      <Dialog
        open={showDelete}
        onClose={() => !isPending && setShowDelete(false)}
        role="alertdialog"
        title="Radera produkten permanent?"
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
          <p>Produkten, dess varianter och dess sida i webbutiken tas bort. Det går inte att ångra.</p>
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
