"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createManualOrder, type ManualOrderLineInput } from "@/app/admin/(authenticated)/orders/new/actions";

type ProductVariant = { id: string; title: string; sku: string | null; price: number; compare_at_price: number | null };
type Product = { id: string; title: string; product_variants: ProductVariant[] };

type Line = ManualOrderLineInput & { title: string; variantTitle: string };

export function ManualOrderForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [paymentMode, setPaymentMode] = useState<"shopify_invoice" | "mark_paid">("shopify_invoice");
  const [error, setError] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  async function search(q: string) {
    setQuery(q);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(`/api/admin/products/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      setResults(data.products ?? []);
    } finally {
      setSearching(false);
    }
  }

  function addLine(product: Product, variant: ProductVariant) {
    setLines((prev) => [
      ...prev,
      {
        productId: product.id,
        variantId: variant.id,
        quantity: 1,
        unitPrice: Number(variant.price),
        title: product.title,
        variantTitle: variant.title === "Default Title" ? "" : variant.title,
      },
    ]);
    setQuery("");
    setResults([]);
  }

  function removeLine(index: number) {
    setLines((prev) => prev.filter((_, i) => i !== index));
  }

  function updateLine(index: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }

  const total = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);

  function submit() {
    setError(null);
    if (lines.length === 0) {
      setError("Lägg till minst en artikel.");
      return;
    }
    startTransition(async () => {
      const result = await createManualOrder({
        email,
        note: note || undefined,
        paymentMode,
        items: lines.map(({ productId, variantId, quantity, unitPrice }) => ({ productId, variantId, quantity, unitPrice })),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.checkoutUrl) {
        setCheckoutUrl(result.checkoutUrl);
      } else if (result.orderId) {
        router.push(`/admin/orders/${result.orderId}`);
      }
    });
  }

  if (checkoutUrl) {
    return (
      <div className="adm-card adm-card-pad">
        <div className="text-sm font-medium text-gray-900">Fakturan är skapad i Shopify.</div>
        <p className="mt-2 text-sm text-gray-500">Skicka denna betalningslänk till kunden. Ordern dyker upp i orderlistan när kunden har betalat.</p>
        <div className="mt-3 flex items-center gap-2">
          <input readOnly value={checkoutUrl} className="adm-input flex-1 text-gray-700" />
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(checkoutUrl)}
            className="adm-btn-primary"
          >
            Kopiera
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="adm-card adm-card-pad">
        <div className="mb-3 adm-card-title">Kund</div>
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="E-post"
          type="email"
          className="adm-input w-full"
        />
      </div>

      <div className="adm-card adm-card-pad">
        <div className="mb-3 adm-card-title">Artiklar</div>

        <div className="relative">
          <input
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Sök produkt…"
            className="adm-input w-full"
          />
          {searching && <div className="mt-1 text-xs text-gray-400">Söker…</div>}
          {results.length > 0 && (
            <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-[var(--adm-shadow-pop)]">
              {results.map((product) => (
                <div key={product.id} className="border-b border-gray-100 last:border-0">
                  <div className="px-3 py-1.5 text-xs font-medium text-gray-900">{product.title}</div>
                  {product.product_variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => addLine(product, v)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-gray-50"
                    >
                      <span className="text-gray-700">{v.title === "Default Title" ? "Standard" : v.title}</span>
                      <span className="text-gray-500">{v.price} kr</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 space-y-2">
          {lines.map((line, i) => (
            <div key={i} className="flex items-center gap-3 text-sm">
              <span className="flex-1 text-gray-900">
                {line.title} {line.variantTitle && <span className="text-gray-400">({line.variantTitle})</span>}
              </span>
              <input
                type="number"
                min={1}
                value={line.quantity}
                onChange={(e) => updateLine(i, { quantity: Math.max(1, Number(e.target.value)) })}
                className="adm-input adm-input-sm w-16 text-right"
              />
              <input
                type="number"
                min={0}
                step="0.01"
                value={line.unitPrice}
                onChange={(e) => updateLine(i, { unitPrice: Math.max(0, Number(e.target.value)) })}
                className="adm-input adm-input-sm w-20 text-right"
              />
              <button type="button" onClick={() => removeLine(i)} className="text-xs text-[#c70a24] hover:text-[#8e0b21]">
                Ta bort
              </button>
            </div>
          ))}
          {lines.length === 0 && <div className="text-sm text-gray-400">Inga artiklar tillagda.</div>}
        </div>

        {lines.length > 0 && (
          <div className="mt-4 flex justify-between border-t border-gray-100 pt-3 text-sm font-semibold text-gray-900">
            <span>Totalt</span>
            <span>{total} kr</span>
          </div>
        )}
      </div>

      <div className="adm-card adm-card-pad">
        <div className="mb-3 adm-card-title">Betalning</div>
        <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <legend className="sr-only">Betalningssätt</legend>
          {(
            [
              ["shopify_invoice", "Betalningslänk (Shopify)", "Skapar ett utkast i Shopify och ger en länk som kunden betalar via. Ordern skapas när kunden betalat."],
              ["mark_paid", "Redan betald", "För betalningar utanför systemet (t.ex. kontant eller banköverföring). Lagret dras direkt."],
            ] as const
          ).map(([mode, title, help]) => (
            <label
              key={mode}
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${paymentMode === mode ? "border-gray-900 bg-gray-50" : "border-gray-200 hover:border-gray-300"}`}
            >
              <input type="radio" name="payment-mode" checked={paymentMode === mode} onChange={() => setPaymentMode(mode)} className="mt-0.5 h-4 w-4" />
              <span>
                <span className="block text-[13px] font-medium text-gray-900">{title}</span>
                <span className="block text-xs text-gray-500">{help}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="mt-4">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Anteckning (valfritt)"
            aria-label="Anteckning"
            className="adm-textarea w-full resize-y"
          />
        </div>

        {error && <div role="alert" className="adm-banner adm-banner-critical mt-3">{error}</div>}

        <button
          type="button"
          onClick={submit}
          disabled={isPending}
          className="adm-btn-primary mt-4"
        >
          {isPending ? "Skapar…" : "Skapa order"}
        </button>
      </div>
    </div>
  );
}
