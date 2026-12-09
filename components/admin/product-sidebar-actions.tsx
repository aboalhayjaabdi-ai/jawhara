"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setProductStatus, updateProductHandle } from "@/app/admin/(authenticated)/products/[id]/actions/core";
import { duplicateProduct } from "@/app/admin/(authenticated)/products/[id]/actions/duplicate";
import { deleteProduct } from "@/app/admin/(authenticated)/products/[id]/actions/delete";
import { DiscountImpactWarning } from "@/components/admin/discount-impact-warning";
import type { DiscountImpact } from "@/lib/admin/discount-guard";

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
    startTransition(async () => {
      const result = await setProductStatus(productId, next);
      if (result.ok) setCurrentStatus(next);
    });
  }

  function saveHandle(confirmed = false) {
    setHandleError(null);
    startTransition(async () => {
      const result = await updateProductHandle(productId, handleValue, confirmed);
      if (result.ok) {
        setNeedsHandleConfirm(false);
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
      if (result.ok) router.push(`/admin/products/${result.newProductId}`);
    });
  }

  function confirmDelete() {
    setDeleteError(null);
    startTransition(async () => {
      const result = await deleteProduct(productId, deleteConfirmText === title);
      if (result.ok) router.push("/admin/products");
      else setDeleteError(result.error);
    });
  }

  return (
    <div className="space-y-6">
      <div className="adm-card p-4 sm:p-5">
        <div className="mb-3 adm-card-title">Status</div>
        <select
          value={currentStatus}
          onChange={(e) => changeStatus(e.target.value as any)}
          disabled={isPending}
          className="adm-input w-full"
        >
          <option value="draft">Utkast</option>
          <option value="active">Aktiv</option>
          <option value="archived">Arkiverad</option>
        </select>
        <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
          <span>Källa</span>
          <span className={`rounded-md px-2 py-0.5 font-semibold uppercase tracking-wide ${source === "shopify" ? "bg-gray-100 text-gray-700" : "text-gray-400"}`}>
            {source === "shopify" ? "Shopify" : "Manuell"}
          </span>
        </div>
      </div>

      <div className="adm-card p-4 sm:p-5">
        <div className="mb-3 adm-card-title">Handle</div>
        <div className="flex gap-2">
          <input value={handleValue} onChange={(e) => setHandleValue(e.target.value)} className="adm-input flex-1" />
          <button type="button" onClick={() => saveHandle(false)} disabled={isPending} className="adm-btn">
            Spara
          </button>
        </div>
        {handleError && <div className="mt-2 text-xs text-rose-600">{handleError}</div>}
        {needsHandleConfirm && (
          <button type="button" onClick={() => saveHandle(true)} className="mt-2 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700">
            Byt ändå
          </button>
        )}
      </div>

      {discountImpact.length > 0 && <DiscountImpactWarning impact={discountImpact} />}

      <div className="adm-card p-4 sm:p-5">
        <div className="mb-3 adm-card-title">Duplicera</div>
        <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
          <input type="checkbox" checked={copyImages} onChange={(e) => setCopyImages(e.target.checked)} /> Kopiera bilder
        </label>
        <label className="mt-1 flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={copyQuantities} onChange={(e) => setCopyQuantities(e.target.checked)} /> Kopiera lagerantal
        </label>
        <button
          type="button"
          onClick={duplicate}
          disabled={isPending}
          className="adm-btn mt-3"
        >
          Duplicera produkt
        </button>
      </div>

      <div className="rounded-lg border border-rose-200 bg-rose-50 p-5">
        <div className="mb-2 text-xs font-semibold text-rose-700">Radera produkt</div>
        <p className="text-xs text-rose-700">
          {reviewCount > 0 && `${reviewCount} recension(er) raderas samtidigt. `}
          {orderItemCount > 0 && `${orderItemCount} orderrad(er) behåller sitt historiska pris men tappar kopplingen till produkten. `}
          Övervägning: arkivera istället för att radera permanent.
        </p>
        {!showDelete ? (
          <button type="button" onClick={() => setShowDelete(true)} className="mt-3 text-[13px] font-medium text-[#c70a24] hover:underline">
            Radera permanent…
          </button>
        ) : (
          <div className="mt-3 space-y-2">
            <label className="text-xs text-rose-700">
              Skriv <strong>{title}</strong> för att bekräfta
            </label>
            <input value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} className="adm-input w-full border-rose-300" />
            {deleteError && <div className="text-xs text-rose-700">{deleteError}</div>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={confirmDelete}
                disabled={isPending || deleteConfirmText !== title}
                className="rounded-md bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Radera permanent
              </button>
              <button type="button" onClick={() => setShowDelete(false)} className="text-xs text-gray-500 hover:text-gray-900">
                Avbryt
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
