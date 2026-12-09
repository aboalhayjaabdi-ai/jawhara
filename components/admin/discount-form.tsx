"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateDiscount, deleteDiscount, syncDiscountNow, type DiscountFormInput } from "@/app/admin/(authenticated)/discounts/[id]/actions";
import { DiscountItemPicker, type PickerItem } from "@/components/admin/discount-item-picker";

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toISOString().slice(0, 16);
}
function fromLocalInput(value: string): string | null {
  if (!value) return null;
  return new Date(value).toISOString();
}

export type DiscountFormInitial = {
  title: string;
  kind: "automatic" | "code";
  code: string | null;
  status: "draft" | "scheduled" | "active" | "expired";
  getPercentage: number | null;
  buyQuantity: number | null;
  buyItemType: "all" | "product" | "collection" | null;
  buyItems: PickerItem[];
  getQuantity: number | null;
  getItemType: "all" | "product" | "collection" | null;
  getItems: PickerItem[];
  combinesWithOrder: boolean;
  combinesWithProduct: boolean;
  combinesWithShipping: boolean;
  usesPerOrderLimit: number | null;
  usageLimit: number | null;
  appliesOncePerCustomer: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

export function DiscountForm({ discountId, initial, allCollections }: { discountId: string; initial: DiscountFormInitial; allCollections: PickerItem[] }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [kind, setKind] = useState(initial.kind);
  const [code, setCode] = useState(initial.code ?? "");
  const [status, setStatus] = useState(initial.status);
  const [shape, setShape] = useState<"order_percentage" | "bxgy">(initial.buyQuantity != null ? "bxgy" : "order_percentage");
  const [getPercentage, setGetPercentage] = useState(initial.getPercentage ?? 100);
  const [buyQuantity, setBuyQuantity] = useState(initial.buyQuantity ?? 2);
  const [buyItemType, setBuyItemType] = useState<"all" | "product" | "collection">(initial.buyItemType ?? "collection");
  const [buyItems, setBuyItems] = useState<PickerItem[]>(initial.buyItems);
  const [getQuantity, setGetQuantity] = useState(initial.getQuantity ?? 1);
  const [getItemType, setGetItemType] = useState<"all" | "product" | "collection">(initial.getItemType ?? "collection");
  const [getItems, setGetItems] = useState<PickerItem[]>(initial.getItems);
  const [combinesWithOrder, setCombinesWithOrder] = useState(initial.combinesWithOrder);
  const [combinesWithProduct, setCombinesWithProduct] = useState(initial.combinesWithProduct);
  const [combinesWithShipping, setCombinesWithShipping] = useState(initial.combinesWithShipping);
  const [usesPerOrderLimit, setUsesPerOrderLimit] = useState(initial.usesPerOrderLimit?.toString() ?? "");
  const [usageLimit, setUsageLimit] = useState(initial.usageLimit?.toString() ?? "");
  const [appliesOncePerCustomer, setAppliesOncePerCustomer] = useState(initial.appliesOncePerCustomer);
  const [startsAt, setStartsAt] = useState(toLocalInput(initial.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(initial.endsAt));

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    setMessage(null);
    const input: DiscountFormInput = {
      title,
      kind,
      code: kind === "code" ? code : null,
      status,
      shape,
      getPercentage,
      buyQuantity: shape === "bxgy" ? buyQuantity : null,
      buyItemType: shape === "bxgy" ? buyItemType : null,
      buyItemIds: shape === "bxgy" && buyItemType !== "all" ? buyItems.map((i) => i.shopifyId) : null,
      getQuantity: shape === "bxgy" ? getQuantity : null,
      getItemType: shape === "bxgy" ? getItemType : null,
      getItemIds: shape === "bxgy" && getItemType !== "all" ? getItems.map((i) => i.shopifyId) : null,
      combinesWithOrder,
      combinesWithProduct,
      combinesWithShipping,
      usesPerOrderLimit: usesPerOrderLimit ? Number(usesPerOrderLimit) : null,
      usageLimit: usageLimit ? Number(usageLimit) : null,
      appliesOncePerCustomer,
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
    };
    startTransition(async () => {
      const result = await updateDiscount(discountId, input);
      if (result.ok) {
        setMessage(result.shopifyWarning ? `Sparat. ${result.shopifyWarning}` : "Sparat.");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function confirmDelete() {
    startTransition(async () => {
      const result = await deleteDiscount(discountId, true);
      if (result.ok) router.push("/admin/discounts");
      else setError(result.error);
    });
  }

  function syncNow() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await syncDiscountNow(discountId);
      if (result.ok) {
        setMessage(result.shopifyWarning ?? "Synkad till Shopify.");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3 adm-card p-4 sm:p-5">
        <div className="adm-card-title">Grundinformation</div>
        <div>
          <label className="adm-label">Titel</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input mt-1 w-full" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="adm-label">Typ</label>
            <select value={kind} onChange={(e) => setKind(e.target.value as "automatic" | "code")} className="adm-input mt-1 w-full">
              <option value="automatic">Automatisk</option>
              <option value="code">Kod</option>
            </select>
          </div>
          <div>
            <label className="adm-label">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="adm-input mt-1 w-full">
              <option value="draft">Utkast</option>
              <option value="scheduled">Schemalagd</option>
              <option value="active">Aktiv</option>
              <option value="expired">Utgången</option>
            </select>
          </div>
        </div>
        {kind === "code" && (
          <div>
            <label className="adm-label">Kod</label>
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="adm-input mt-1 w-full font-mono" />
          </div>
        )}
      </div>

      <div className="space-y-3 adm-card p-4 sm:p-5">
        <div className="adm-card-title">Rabattform</div>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={shape === "order_percentage"} onChange={() => setShape("order_percentage")} />
            Procent på hela ordern
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={shape === "bxgy"} onChange={() => setShape("bxgy")} />
            Köp X få Y
          </label>
        </div>

        {shape === "order_percentage" && (
          <div>
            <label className="adm-label">Procent av ordersumman</label>
            <input type="number" min={1} max={100} value={getPercentage} onChange={(e) => setGetPercentage(Number(e.target.value))} className="adm-input mt-1 w-24" />
          </div>
        )}

        {shape === "bxgy" && (
          <div className="space-y-4">
            <div className="rounded-md border border-gray-100 bg-gray-50 p-3">
              <div className="mb-2 text-xs font-semibold text-gray-600">Köp-villkor</div>
              <div className="mb-2 flex items-center gap-3">
                <label className="adm-label">Antal att köpa</label>
                <input type="number" min={1} value={buyQuantity} onChange={(e) => setBuyQuantity(Number(e.target.value))} className="adm-input adm-input-sm w-20 px-2" />
                <select value={buyItemType} onChange={(e) => setBuyItemType(e.target.value as typeof buyItemType)} className="adm-input adm-input-sm px-2">
                  <option value="all">Alla produkter</option>
                  <option value="product">Specifika produkter</option>
                  <option value="collection">Specifika kollektioner</option>
                </select>
              </div>
              <DiscountItemPicker itemType={buyItemType} selected={buyItems} onChange={setBuyItems} allCollections={allCollections} />
            </div>

            <div className="rounded-md border border-gray-100 bg-gray-50 p-3">
              <div className="mb-2 text-xs font-semibold text-gray-600">Få-villkor</div>
              <div className="mb-2 flex items-center gap-3">
                <label className="adm-label">Antal gratis/rabatterade</label>
                <input type="number" min={1} value={getQuantity} onChange={(e) => setGetQuantity(Number(e.target.value))} className="adm-input adm-input-sm w-20 px-2" />
                <select value={getItemType} onChange={(e) => setGetItemType(e.target.value as typeof getItemType)} className="adm-input adm-input-sm px-2">
                  <option value="all">Alla produkter</option>
                  <option value="product">Specifika produkter</option>
                  <option value="collection">Specifika kollektioner</option>
                </select>
              </div>
              <DiscountItemPicker itemType={getItemType} selected={getItems} onChange={setGetItems} allCollections={allCollections} />
              <div className="mt-2 flex items-center gap-2">
                <label className="adm-label">Procent rabatt på dessa</label>
                <input type="number" min={1} max={100} value={getPercentage} onChange={(e) => setGetPercentage(Number(e.target.value))} className="adm-input adm-input-sm w-20 px-2" />
              </div>
            </div>

            <div>
              <label className="adm-label">Max antal tillämpningar per order (lämna tomt för obegränsat)</label>
              <input
                type="number"
                min={1}
                value={usesPerOrderLimit}
                onChange={(e) => setUsesPerOrderLimit(e.target.value)}
                className="adm-input mt-1 w-24"
              />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 adm-card p-4 sm:p-5">
        <div className="adm-card-title">Kombinationer</div>
        <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900"><input type="checkbox" checked={combinesWithOrder} onChange={(e) => setCombinesWithOrder(e.target.checked)} /> Kan kombineras med andra ordernivå-rabatter</label>
        <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900"><input type="checkbox" checked={combinesWithProduct} onChange={(e) => setCombinesWithProduct(e.target.checked)} /> Kan kombineras med andra produktrabatter</label>
        <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900"><input type="checkbox" checked={combinesWithShipping} onChange={(e) => setCombinesWithShipping(e.target.checked)} /> Kan kombineras med fraktrabatter</label>
      </div>

      <div className="space-y-3 adm-card p-4 sm:p-5">
        <div className="adm-card-title">Användningsgränser</div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="adm-label">Max totalt antal användningar</label>
            <input type="number" min={1} value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} placeholder="Obegränsat" className="adm-input mt-1 w-full" />
          </div>
          <label className="mt-6 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={appliesOncePerCustomer} onChange={(e) => setAppliesOncePerCustomer(e.target.checked)} /> Endast en gång per kund
          </label>
        </div>
      </div>

      <div className="space-y-3 adm-card p-4 sm:p-5">
        <div className="adm-card-title">Schemaläggning</div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="adm-label">Startar</label>
            <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="adm-input mt-1 w-full" />
          </div>
          <div>
            <label className="adm-label">Slutar (valfritt)</label>
            <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="adm-input mt-1 w-full" />
          </div>
        </div>
        <p className="text-xs text-gray-400">Status sätts automatiskt mellan "Schemalagd" → "Aktiv" → "Utgången" baserat på dessa datum (kontrolleras varje gång rabattlistan laddas).</p>
      </div>

      {message && <div className="text-[13px] text-[#0c5132]">{message}</div>}
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
            {isPending ? "Sparar…" : "Spara"}
          </button>
          <button
            type="button"
            onClick={syncNow}
            disabled={isPending}
            className="adm-btn"
          >
            Synka till Shopify nu
          </button>
        </div>
        {!showDelete ? (
          <button type="button" onClick={() => setShowDelete(true)} className="text-[13px] font-medium text-[#c70a24] hover:underline">
            Radera permanent…
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <input
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder={`Skriv "${title}" för att bekräfta`}
              className="adm-input border-rose-300"
            />
            <button type="button" onClick={confirmDelete} disabled={isPending || deleteConfirmText !== title} className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
              Radera permanent
            </button>
            <button type="button" onClick={() => setShowDelete(false)} className="text-xs text-gray-500">
              Avbryt
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
