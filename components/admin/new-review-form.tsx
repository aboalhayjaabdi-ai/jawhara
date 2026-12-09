"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createReview } from "@/app/admin/(authenticated)/reviews/new/actions";

type ProductResult = { id: string; title: string };

export function NewReviewForm() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProductResult[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<ProductResult | null>(null);
  const [rating, setRating] = useState(5);
  const [authorName, setAuthorName] = useState("");
  const [body, setBody] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("approved");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isSearching, setIsSearching] = useState(false);

  async function search(q: string) {
    setQuery(q);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const res = await fetch(`/api/admin/products/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      setResults((data.products ?? []).map((p: any) => ({ id: p.id, title: p.title })));
    } finally {
      setIsSearching(false);
    }
  }

  function submit() {
    setError(null);
    if (!selectedProduct) {
      setError("Välj en produkt.");
      return;
    }
    startTransition(async () => {
      const result = await createReview({
        productId: selectedProduct.id,
        rating,
        authorName: authorName || null,
        body: body || null,
        customerEmail: customerEmail || null,
        status,
      });
      if (result.ok) router.push(`/admin/reviews/${result.reviewId}`);
      else setError(result.error);
    });
  }

  return (
    <div className="space-y-4 adm-card p-4 sm:p-5">
      <div>
        <label className="adm-label">Produkt</label>
        {selectedProduct ? (
          <div className="mt-1 flex items-center justify-between rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
            <span>{selectedProduct.title}</span>
            <button type="button" onClick={() => setSelectedProduct(null)} className="text-xs text-gray-500 underline">
              Byt
            </button>
          </div>
        ) : (
          <>
            <input
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Sök produkt…"
              className="adm-input mt-1 w-full"
            />
            {isSearching && <div className="mt-1 text-xs text-gray-400">Söker…</div>}
            {results.length > 0 && (
              <div className="mt-1 max-h-48 overflow-y-auto rounded-md border border-gray-200">
                {results.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedProduct(p);
                      setResults([]);
                      setQuery("");
                    }}
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50"
                  >
                    {p.title}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="adm-label">Betyg</label>
          <select value={rating} onChange={(e) => setRating(Number(e.target.value))} className="adm-input mt-1 w-full">
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} stjärn{n === 1 ? "a" : "or"}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="adm-label">Status</label>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="adm-input mt-1 w-full">
            <option value="approved">Godkänd (publiceras direkt)</option>
            <option value="pending">Väntar på granskning</option>
            <option value="rejected">Avvisad</option>
          </select>
        </div>
      </div>

      <div>
        <label className="adm-label">Författare</label>
        <input value={authorName} onChange={(e) => setAuthorName(e.target.value)} placeholder="Anonym" className="adm-input mt-1 w-full" />
      </div>

      <div>
        <label className="adm-label">Text</label>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} className="adm-input mt-1 w-full" />
      </div>

      <div>
        <label className="adm-label">Kundens e-post (valfritt)</label>
        <input value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="namn@exempel.se" className="adm-input mt-1 w-full" />
        <p className="mt-1 text-xs text-gray-400">
          Om angiven kontrolleras automatiskt mot riktig orderhistorik om kunden faktiskt köpt produkten -- "Verifierat köp" sätts
          endast när det stämmer, aldrig manuellt.
        </p>
      </div>

      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <button type="button" onClick={submit} disabled={isPending} className="adm-btn-primary">
        {isPending ? "Skapar…" : "Skapa recension"}
      </button>
    </div>
  );
}
