"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateDiscount, deleteDiscount, syncDiscountNow, type DiscountFormInput } from "@/app/admin/(authenticated)/discounts/[id]/actions";
import { DiscountItemPicker, type PickerItem } from "@/components/admin/discount-item-picker";
import { Card } from "./ui";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

/** ISO timestamp -> value for <input type="datetime-local">, in the browser's own time zone (the
 * same zone fromLocalInput reads it back in -- using toISOString() here showed UTC and shifted the
 * stored time by the UTC offset on every save). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

  const [error, setError] = useState<string | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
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
        toast("Rabatten sparades");
        if (result.shopifyWarning) toast(result.shopifyWarning, { error: true, duration: 8000 });
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function confirmDelete() {
    startTransition(async () => {
      const result = await deleteDiscount(discountId, true);
      if (result.ok) {
        toast("Rabatten raderades");
        router.push("/admin/discounts");
      } else setError(result.error);
    });
  }

  function syncNow() {
    setError(null);
    startTransition(async () => {
      const result = await syncDiscountNow(discountId);
      if (result.ok) {
        if (result.shopifyWarning) toast(result.shopifyWarning, { error: true, duration: 8000 });
        else toast("Synkad till Shopify");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  const radio = "flex min-h-[2.25rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900";
  const itemTypeSelect = (value: string, onChange: (v: "all" | "product" | "collection") => void, label: string) => (
    <select value={value} onChange={(e) => onChange(e.target.value as "all" | "product" | "collection")} aria-label={label} className="adm-select w-full">
      <option value="all">Alla produkter</option>
      <option value="product">Specifika produkter</option>
      <option value="collection">Specifika kollektioner</option>
    </select>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card title="Grundinformation" bodyClassName="space-y-3">
        <label className="block">
          <span className="adm-label">Titel</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input w-full" />
        </label>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <label className="block">
            <span className="adm-label">Metod</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as "automatic" | "code")} className="adm-select w-full">
              <option value="code">Rabattkod</option>
              <option value="automatic">Automatisk rabatt</option>
            </select>
          </label>
          <label className="block">
            <span className="adm-label">Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="adm-select w-full">
              <option value="draft">Utkast</option>
              <option value="scheduled">Schemalagd</option>
              <option value="active">Aktiv</option>
              <option value="expired">Utgången</option>
            </select>
          </label>
        </div>
        {kind === "code" && (
          <label className="block">
            <span className="adm-label">Rabattkod</span>
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" spellCheck={false} className="adm-input w-full font-mono" />
            <span className="adm-help mt-1 block">Kunden anger koden i kassan.</span>
          </label>
        )}
      </Card>

      <Card title="Värde" bodyClassName="space-y-3">
        <div className="flex flex-col sm:flex-row sm:gap-6">
          <label className={radio}>
            <input type="radio" name="shape" checked={shape === "order_percentage"} onChange={() => setShape("order_percentage")} className="h-4 w-4" />
            Procent på hela ordern
          </label>
          <label className={radio}>
            <input type="radio" name="shape" checked={shape === "bxgy"} onChange={() => setShape("bxgy")} className="h-4 w-4" />
            Köp X få Y
          </label>
        </div>

        {shape === "order_percentage" && (
          <label className="block">
            <span className="adm-label">Procent av ordersumman</span>
            <div className="relative w-32">
              <input type="number" inputMode="numeric" min={1} max={100} value={getPercentage} onChange={(e) => setGetPercentage(Number(e.target.value))} className="adm-input w-full pr-7" />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-gray-500">%</span>
            </div>
          </label>
        )}

        {shape === "bxgy" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-gray-200 p-3">
              <div className="mb-2 text-[13px] font-semibold text-gray-900">Kunden köper</div>
              <div className="mb-2 grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
                <label className="block">
                  <span className="adm-label">Antal</span>
                  <input type="number" inputMode="numeric" min={1} value={buyQuantity} onChange={(e) => setBuyQuantity(Number(e.target.value))} className="adm-input w-full" />
                </label>
                <label className="block">
                  <span className="adm-label">Av</span>
                  {itemTypeSelect(buyItemType, setBuyItemType, "Köp-villkor gäller")}
                </label>
              </div>
              <DiscountItemPicker itemType={buyItemType} selected={buyItems} onChange={setBuyItems} allCollections={allCollections} />
            </div>

            <div className="rounded-lg border border-gray-200 p-3">
              <div className="mb-2 text-[13px] font-semibold text-gray-900">Kunden får</div>
              <div className="mb-2 grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
                <label className="block">
                  <span className="adm-label">Antal</span>
                  <input type="number" inputMode="numeric" min={1} value={getQuantity} onChange={(e) => setGetQuantity(Number(e.target.value))} className="adm-input w-full" />
                </label>
                <label className="block">
                  <span className="adm-label">Av</span>
                  {itemTypeSelect(getItemType, setGetItemType, "Få-villkor gäller")}
                </label>
              </div>
              <DiscountItemPicker itemType={getItemType} selected={getItems} onChange={setGetItems} allCollections={allCollections} />
              <label className="mt-2 block">
                <span className="adm-label">Rabatt på dessa (100 % = gratis)</span>
                <div className="relative w-32">
                  <input type="number" inputMode="numeric" min={1} max={100} value={getPercentage} onChange={(e) => setGetPercentage(Number(e.target.value))} className="adm-input w-full pr-7" />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-gray-500">%</span>
                </div>
              </label>
            </div>

            <label className="block">
              <span className="adm-label">Max antal tillämpningar per order</span>
              <input type="number" inputMode="numeric" min={1} value={usesPerOrderLimit} onChange={(e) => setUsesPerOrderLimit(e.target.value)} placeholder="Obegränsat" className="adm-input w-40" />
            </label>
          </div>
        )}
      </Card>

      <Card title="Kombinationer" bodyClassName="space-y-0.5">
        <label className={radio}>
          <input type="checkbox" checked={combinesWithOrder} onChange={(e) => setCombinesWithOrder(e.target.checked)} className="h-4 w-4 flex-shrink-0" /> Kan kombineras med andra orderrabatter
        </label>
        <label className={radio}>
          <input type="checkbox" checked={combinesWithProduct} onChange={(e) => setCombinesWithProduct(e.target.checked)} className="h-4 w-4 flex-shrink-0" /> Kan kombineras med produktrabatter
        </label>
        <label className={radio}>
          <input type="checkbox" checked={combinesWithShipping} onChange={(e) => setCombinesWithShipping(e.target.checked)} className="h-4 w-4 flex-shrink-0" /> Kan kombineras med fraktrabatter
        </label>
      </Card>

      <Card title="Användningsgränser" bodyClassName="space-y-2">
        <label className="block">
          <span className="adm-label">Max antal användningar totalt</span>
          <input type="number" inputMode="numeric" min={1} value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} placeholder="Obegränsat" className="adm-input w-40" />
        </label>
        <label className={radio}>
          <input type="checkbox" checked={appliesOncePerCustomer} onChange={(e) => setAppliesOncePerCustomer(e.target.checked)} className="h-4 w-4 flex-shrink-0" /> Endast en gång per kund
        </label>
      </Card>

      <Card title="Aktiva datum" bodyClassName="space-y-2">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="adm-label">Startar</span>
            <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="adm-input w-full" />
          </label>
          <label className="block">
            <span className="adm-label">Slutar (valfritt)</span>
            <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="adm-input w-full" />
          </label>
        </div>
        <p className="adm-help">Status växlar automatiskt Schemalagd → Aktiv → Utgången utifrån datumen.</p>
      </Card>

      {error && (
        <div role="alert" className="adm-banner adm-banner-critical">
          {error}
        </div>
      )}
      <div className="flex flex-col-reverse gap-3 border-t border-gray-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={() => (setDeleteConfirmText(""), setShowDelete(true))} className="adm-btn text-[#c70a24]">
          Radera rabatt
        </button>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <button type="button" onClick={syncNow} disabled={isPending} className="adm-btn">
            Synka till Shopify
          </button>
          <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
            {isPending ? "Sparar…" : "Spara"}
          </button>
        </div>
      </div>

      <Dialog
        open={showDelete}
        onClose={() => !isPending && setShowDelete(false)}
        role="alertdialog"
        title="Radera rabatten permanent?"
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
          <p>Rabatten slutar gälla direkt och tas bort från Shopify. Det går inte att ångra.</p>
          <label className="block">
            <span className="adm-label">
              Skriv <strong className="font-semibold text-gray-900">{title}</strong> för att bekräfta
            </span>
            <input value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} autoComplete="off" className="adm-input w-full" />
          </label>
        </div>
      </Dialog>
    </div>
  );
}
