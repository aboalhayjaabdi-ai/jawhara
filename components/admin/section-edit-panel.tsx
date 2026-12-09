"use client";

import { useState, useTransition } from "react";
import { updateSectionConfigAction } from "@/app/admin/(authenticated)/storefront/actions/sections";
import { ImageUploadField } from "@/components/admin/image-upload-field";
import type { Section } from "@/lib/admin/storefront-layout";

type CollectionOption = { handle: string; title: string };

export function SectionEditPanel({
  section,
  allCollections,
  onSaved,
}: {
  section: Section;
  allCollections: CollectionOption[];
  onSaved: () => void;
}) {
  const [config, setConfig] = useState<Record<string, any>>(section.config);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [productQuery, setProductQuery] = useState("");
  const [productResults, setProductResults] = useState<{ handle: string; title: string }[]>([]);

  function set(key: string, value: unknown) {
    setConfig((prev) => ({ ...prev, [key]: value }));
  }

  function save() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await updateSectionConfigAction(section.id, config);
      if (result.ok) {
        setMessage("Sparat.");
        onSaved();
      } else {
        setError(result.error);
      }
    });
  }

  async function searchProducts(q: string) {
    setProductQuery(q);
    if (q.trim().length < 2) {
      setProductResults([]);
      return;
    }
    const res = await fetch(`/api/admin/storefront/products?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    setProductResults(data.products ?? []);
  }

  return (
    <div className="space-y-3 rounded-md border border-gray-200 bg-gray-50 p-4">
      {section.type === "hero" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
              <input type="radio" checked={config.variant === "centered-cta"} onChange={() => set("variant", "centered-cta")} /> Centrerad knapp
            </label>
            <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
              <input type="radio" checked={config.variant === "split-bottom"} onChange={() => set("variant", "split-bottom")} /> Rubrik + knapp
            </label>
          </div>
          <ImageUploadField label="Skrivbordsbild" value={config.desktopImage ?? ""} onChange={(url) => set("desktopImage", url)} />
          <ImageUploadField label="Mobilbild (valfri, faller tillbaka på skrivbordsbilden)" value={config.mobileImage ?? ""} onChange={(url) => set("mobileImage", url)} />
          {config.variant === "split-bottom" && (
            <div>
              <label className="adm-label">Rubriktext (radbryt med Enter)</label>
              <textarea value={config.heading ?? ""} onChange={(e) => set("heading", e.target.value)} rows={2} className="adm-input mt-1 w-full" />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="adm-label">Knapptext</label>
              <input value={config.buttonText ?? ""} onChange={(e) => set("buttonText", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
            <div>
              <label className="adm-label">Knapplänk</label>
              <input value={config.buttonHref ?? ""} onChange={(e) => set("buttonHref", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="adm-label">Höjd (CSS, t.ex. 720px eller 100vh)</label>
              <input value={config.height ?? ""} onChange={(e) => set("height", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
            <div>
              <label className="adm-label">Höjd på mobil (valfri, CSS)</label>
              <input value={config.mobileHeight ?? ""} onChange={(e) => set("mobileHeight", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
          </div>
          <div>
            <label className="adm-label">Mobilbildens fokus (valfri, CSS object-position, t.ex. 50% 25%)</label>
            <input value={config.mobileObjectPosition ?? ""} onChange={(e) => set("mobileObjectPosition", e.target.value)} className="adm-input mt-1 w-40" />
          </div>
          <div>
            <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
              <input type="checkbox" checked={config.overlayHeader === true} onChange={(e) => set("overlayHeader", e.target.checked)} />
              Genomskinlig meny ovanpå bilden (bara när bannern är första sektionen på startsidan)
            </label>
          </div>
          <div>
            <label className="adm-label">Text högst upp (valfri, ej klickbar)</label>
            <input value={config.topText ?? ""} onChange={(e) => set("topText", e.target.value)} className="adm-input mt-1 w-full" />
          </div>
          <div>
            <label className="adm-label">Bildanpassning</label>
            <select value={config.fit ?? "cover"} onChange={(e) => set("fit", e.target.value)} className="adm-input mt-1 w-full">
              <option value="cover">Fyll bannern (kan beskära kanter)</option>
              <option value="contain">Visa hela bilden (aldrig beskuren)</option>
            </select>
          </div>
        </>
      )}

      {section.type === "marquee" && (
        <div>
          <label className="adm-label">Rullande texter (en per rad)</label>
          <textarea
            value={(config.items ?? []).join("\n")}
            onChange={(e) => set("items", e.target.value.split("\n"))}
            rows={4}
            className="adm-input mt-1 w-full"
          />
        </div>
      )}

      {section.type === "product_list" && (
        <>
          <div>
            <label className="adm-label">Rubrik</label>
            <input value={config.heading ?? ""} onChange={(e) => set("heading", e.target.value)} className="adm-input mt-1 w-full" />
          </div>
          <div>
            <label className="adm-label">Kollektion</label>
            <select value={config.collectionHandle ?? ""} onChange={(e) => set("collectionHandle", e.target.value)} className="adm-input mt-1 w-full">
              <option value="">Välj kollektion…</option>
              <option value="all">Alla produkter</option>
              {allCollections.map((c) => (
                <option key={c.handle} value={c.handle}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="adm-label">Antal produkter</label>
              <input type="number" min={1} value={config.limit ?? 4} onChange={(e) => set("limit", Number(e.target.value))} className="adm-input mt-1 w-full" />
            </div>
            <div>
              <label className="adm-label">Layout</label>
              <select value={config.layout ?? "grid"} onChange={(e) => set("layout", e.target.value)} className="adm-input mt-1 w-full">
                <option value="grid">Rutnät</option>
                <option value="carousel">Karusell</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="adm-label">Knapptext (valfri, standard "Visa alla")</label>
              <input value={config.buttonText ?? ""} onChange={(e) => set("buttonText", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
            <div>
              <label className="adm-label">Knapplänk (valfri)</label>
              <input value={config.buttonHref ?? ""} onChange={(e) => set("buttonHref", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="adm-label">Sortering</label>
              <select value={config.sort ?? "manual"} onChange={(e) => set("sort", e.target.value)} className="adm-input mt-1 w-full">
                <option value="manual">Kollektionens ordning</option>
                <option value="best-selling">Mest sålda (verklig försäljning, 90 dagar)</option>
              </select>
            </div>
            <div>
              <label className="adm-label">Stil</label>
              <select value={config.style ?? "default"} onChange={(e) => set("style", e.target.value)} className="adm-input mt-1 w-full">
                <option value="default">Standard</option>
                <option value="campaign">Kampanj (centrerad rubrik, knapp under)</option>
              </select>
            </div>
          </div>
          {config.style === "campaign" && (
            <div>
              <label className="adm-label">Introtext (valfri)</label>
              <input value={config.intro ?? ""} onChange={(e) => set("intro", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
          )}
          <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
            <input type="checkbox" checked={config.unique === true} onChange={(e) => set("unique", e.target.checked)} />
            Hoppa över produkter som redan visas i sektioner ovanför
          </label>
        </>
      )}

      {section.type === "text" && (
        <div>
          <label className="adm-label">Text</label>
          <input value={config.text ?? ""} onChange={(e) => set("text", e.target.value)} className="adm-input mt-1 w-full" />
        </div>
      )}

      {section.type === "collection_links" && (
        <>
          <div>
            <label className="adm-label">Rubrik (valfri)</label>
            <input value={config.heading ?? ""} onChange={(e) => set("heading", e.target.value)} className="adm-input mt-1 w-full" />
          </div>
          <div>
            <label className="adm-label mb-1">Kollektioner (visas i tur och ordning)</label>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-gray-200 bg-white p-2">
              {allCollections.map((c) => {
                const handles: string[] = config.handles ?? [];
                const checked = handles.includes(c.handle);
                return (
                  <label key={c.handle} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => set("handles", e.target.checked ? [...handles, c.handle] : handles.filter((h) => h !== c.handle))}
                    />
                    {c.title}
                  </label>
                );
              })}
            </div>
          </div>
        </>
      )}

      {section.type === "featured_product" && (
        <div>
          <label className="adm-label">Produkt</label>
          {config.handle ? (
            <div className="mt-1 flex items-center justify-between rounded-md border border-gray-200 bg-white px-3 py-2 text-sm">
              <span>{config.handle}</span>
              <button type="button" onClick={() => set("handle", "")} className="text-xs text-gray-500 underline">
                Byt
              </button>
            </div>
          ) : (
            <>
              <input
                value={productQuery}
                onChange={(e) => searchProducts(e.target.value)}
                placeholder="Sök produkt…"
                className="adm-input mt-1 w-full"
              />
              {productResults.length > 0 && (
                <div className="mt-1 max-h-40 overflow-y-auto rounded-md border border-gray-200 bg-white">
                  {productResults.map((p) => (
                    <button
                      key={p.handle}
                      type="button"
                      onClick={() => {
                        set("handle", p.handle);
                        setProductResults([]);
                        setProductQuery("");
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
      )}

      {section.type === "comparison_slider" && (
        <>
          <ImageUploadField label="Bild före" value={config.beforeImage ?? ""} onChange={(url) => set("beforeImage", url)} />
          <ImageUploadField label="Bild efter" value={config.afterImage ?? ""} onChange={(url) => set("afterImage", url)} />
          <div>
            <label className="adm-label">Rubrik (valfri)</label>
            <input value={config.heading ?? ""} onChange={(e) => set("heading", e.target.value)} className="adm-input mt-1 w-full" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="adm-label">Knapptext (valfri)</label>
              <input value={config.buttonText ?? ""} onChange={(e) => set("buttonText", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
            <div>
              <label className="adm-label">Knapplänk (valfri)</label>
              <input value={config.buttonHref ?? ""} onChange={(e) => set("buttonHref", e.target.value)} className="adm-input mt-1 w-full" />
            </div>
          </div>
        </>
      )}

      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      {message && <div className="text-[13px] text-[#0c5132]">{message}</div>}
      <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
        {isPending ? "Sparar…" : "Spara"}
      </button>
    </div>
  );
}
