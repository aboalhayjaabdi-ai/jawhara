"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { financialStatusLabel, fulfillmentStatusLabel, STATUS_TONE_CLASSES } from "@/lib/admin/order-status-labels";
import { IconSearch, IconX, IconOrders, IconProduct, IconClock, IconChevronLeft, IconArrowRight } from "./icons";

/* ------------------------------------------------------------------ types */

type OrderHit = {
  id: string;
  order_number: string;
  created_at: string;
  total_price: number | null;
  currency_code: string;
  financial_status: string | null;
  fulfillment_status: string | null;
  cancelled_at: string | null;
  is_test_order: boolean;
  customer_name: string | null;
  email: string | null;
  field: string;
  matched: string | null;
};
type CustomerHit = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  orders_count: number;
  field: string;
  matched: string | null;
};
type ProductHit = {
  id: string;
  title: string;
  handle: string;
  status: string;
  image_url: string | null;
  variant_count: number;
  inventory: number;
  min_price: number | null;
  field: string;
  matched: string | null;
};
type SearchResults = {
  orders: OrderHit[];
  customers: CustomerHit[];
  products: ProductHit[];
  orders_total: number;
  customers_total: number;
  products_total: number;
  error?: string;
};

type Item = { key: string; href: string };

const FIELD_LABEL: Record<string, string> = {
  order_number: "Ordernummer",
  email: "E-post",
  phone: "Telefon",
  customer: "Kund",
  address_name: "Mottagare",
  zip: "Postnummer",
  address: "Adress",
  tracking: "Spårning",
  sku: "SKU",
  item: "Artikel",
  name: "Namn",
  title: "Titel",
  barcode: "Streckkod",
  id: "ID",
  variant: "Variant",
  handle: "Handle",
  tag: "Tagg",
  type: "Typ",
};

/* ------------------------------------------------------------------ helpers */

// Mirrors public.search_fold() in the database: 1:1 character folding, so an index found in the
// folded string is also the index in the original -- used to highlight the matched part.
const FOLD_FROM = "åäöàáâãèéêëìíîïòóôõùúûüýÿñçøæ";
const FOLD_TO = "aaoaaaaeeeeiiiiooooouuuuyyncoa";
function fold(s: string): string {
  let out = "";
  for (const ch of s.toLowerCase()) {
    const i = FOLD_FROM.indexOf(ch);
    out += i >= 0 ? FOLD_TO[i] : ch;
  }
  return out;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const words = fold(query)
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (!text || words.length === 0) return <>{text}</>;
  const folded = fold(text);
  // Mark every range covered by any query word.
  const marks = new Array(text.length).fill(false);
  for (const w of words) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(w, from);
      if (at < 0) break;
      for (let k = at; k < at + w.length && k < marks.length; k++) marks[k] = true;
      from = at + w.length;
    }
  }
  const parts: { t: string; m: boolean }[] = [];
  for (let k = 0; k < text.length; k++) {
    const last = parts[parts.length - 1];
    if (last && last.m === marks[k]) last.t += text[k];
    else parts.push({ t: text[k], m: marks[k] });
  }
  return (
    <>
      {parts.map((p, i) =>
        p.m ? (
          <mark key={i} className="rounded-[3px] bg-[#fff1a8] px-px text-inherit">
            {p.t}
          </mark>
        ) : (
          <span key={i}>{p.t}</span>
        ),
      )}
    </>
  );
}

function money(amount: number | null, currency: string) {
  if (amount == null) return "";
  return `${Math.round(Number(amount)).toLocaleString("sv-SE")} ${currency === "SEK" ? "kr" : currency}`;
}

function shortDate(iso: string) {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("sv-SE", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

const RECENT_KEY = "jawhara-admin-recent-searches";
function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}
function pushRecent(q: string) {
  try {
    const next = [q, ...readRecent().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable (private mode) -- recent searches are a convenience only
  }
}

/* ------------------------------------------------------------------ data hook */

const cache = new Map<string, SearchResults>();

function useAdminSearch(query: string) {
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (trimmed.length < 2) {
      setResults(null);
      setLoading(false);
      setError(null);
      return;
    }
    const cached = cache.get(trimmed.toLowerCase());
    if (cached) {
      setResults(cached);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    // Short debounce: fast enough to feel live while typing, without a request per keystroke.
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(trimmed)}&limit=6`, { signal: controller.signal });
        const json = (await res.json()) as SearchResults;
        if (!res.ok) throw new Error(json.error || "Sökningen misslyckades.");
        if (cache.size > 50) cache.delete(cache.keys().next().value as string);
        cache.set(trimmed.toLowerCase(), json);
        setResults(json);
        setError(null);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setError((e as Error).message || "Sökningen misslyckades.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  return { results, loading, error };
}

/* ------------------------------------------------------------------ results panel */

function ResultsPanel({
  query,
  results,
  loading,
  error,
  activeIndex,
  onHover,
  onNavigate,
  recent,
  onPickRecent,
  listId,
}: {
  query: string;
  results: SearchResults | null;
  loading: boolean;
  error: string | null;
  activeIndex: number;
  onHover: (i: number) => void;
  onNavigate: (href: string) => void;
  recent: string[];
  onPickRecent: (q: string) => void;
  listId: string;
}) {
  const trimmed = query.trim();
  const enc = encodeURIComponent(trimmed);
  let idx = -1;
  const optionProps = (href: string) => {
    idx += 1;
    const i = idx;
    return {
      id: `${listId}-opt-${i}`,
      role: "option" as const,
      "aria-selected": activeIndex === i,
      onMouseMove: () => onHover(i),
      onClick: (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onNavigate(href);
      },
      href,
      className: `flex items-start gap-3 rounded-lg px-3 py-2 text-left ${activeIndex === i ? "bg-gray-100" : ""}`,
    };
  };

  if (trimmed.length < 2) {
    return (
      <div className="p-2">
        {recent.length > 0 ? (
          <>
            <div className="px-3 pb-1 pt-1 text-xs font-semibold text-gray-500">Senaste sökningar</div>
            {recent.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onPickRecent(r)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] text-gray-900 hover:bg-gray-100"
              >
                <IconClock size={18} className="text-gray-400" />
                {r}
              </button>
            ))}
          </>
        ) : (
          <div className="px-3 py-6 text-center text-[13px] text-gray-500">
            Sök på ordernummer, namn, e-post, telefon, adress, postnummer, spårningsnummer, produkt eller SKU.
          </div>
        )}
      </div>
    );
  }

  if (error) return <div className="px-4 py-6 text-center text-[13px] text-[#c70a24]">{error}</div>;

  if (!results) {
    return (
      <div className="space-y-2 p-3" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 px-1">
            <div className="adm-skeleton h-8 w-8 flex-shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="adm-skeleton h-3 w-1/3" />
              <div className="adm-skeleton h-3 w-2/3" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  const none = results.orders.length + results.customers.length + results.products.length === 0;
  if (none) {
    return (
      <div className="px-4 py-8 text-center">
        <div className="text-[13px] font-semibold text-gray-900">Inga träffar för ”{trimmed}”</div>
        <div className="mt-1 text-xs text-gray-500">Kontrollera stavningen eller sök på något annat, t.ex. telefon eller postnummer.</div>
      </div>
    );
  }

  const groupHeader = (title: string, total: number, shown: number, href: string) => (
    <div className="flex items-center justify-between px-3 pb-1 pt-2">
      <span className="text-xs font-semibold text-gray-500">
        {title} <span className="font-normal text-gray-400">{total}</span>
      </span>
      {total > shown && (
        <Link
          href={href}
          onClick={(e) => {
            e.preventDefault();
            onNavigate(href);
          }}
          className="text-xs font-medium text-[#005bd3] hover:underline"
        >
          Visa alla
        </Link>
      )}
    </div>
  );

  const sections: Record<Group, () => React.ReactNode> = {
    orders: () =>
      results.orders.length > 0 && (
        <div role="group" aria-label="Ordrar">
          {groupHeader("Ordrar", results.orders_total, results.orders.length, `/admin/orders?q=${enc}`)}
          {results.orders.map((o) => {
            const fin = financialStatusLabel(o.financial_status, o.cancelled_at);
            const ful = fulfillmentStatusLabel(o.fulfillment_status);
            const href = `/admin/orders/${o.id}`;
            return (
              <a key={o.id} {...optionProps(href)}>
                <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500">
                  <IconOrders size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[13px] font-semibold text-gray-900">
                      <Highlight text={o.order_number} query={trimmed} />
                    </span>
                    <span className={STATUS_TONE_CLASSES[fin.tone]}>{fin.label}</span>
                    <span className={STATUS_TONE_CLASSES[ful.tone]}>{ful.label}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-gray-500">
                    {[o.customer_name || o.email, shortDate(o.created_at), money(o.total_price, o.currency_code)].filter(Boolean).join(" · ")}
                  </span>
                  {o.field !== "order_number" && o.matched && (
                    <span className="mt-0.5 block truncate text-xs text-gray-500">
                      <span className="text-gray-400">{FIELD_LABEL[o.field] ?? o.field}: </span>
                      <Highlight text={o.matched} query={trimmed} />
                    </span>
                  )}
                </span>
              </a>
            );
          })}
        </div>
      ),
    customers: () =>
      results.customers.length > 0 && (
        <div role="group" aria-label="Kunder">
          {groupHeader("Kunder", results.customers_total, results.customers.length, `/admin/customers?q=${enc}`)}
          {results.customers.map((c) => {
            const name = [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || "Namnlös kund";
            const initials = (c.first_name?.[0] ?? "") + (c.last_name?.[0] ?? "") || (c.email?.[0] ?? "?");
            const href = `/admin/customers/${c.id}`;
            return (
              <a key={c.id} {...optionProps(href)}>
                <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#e3f1df] text-[11px] font-semibold uppercase text-[#0c5132]">
                  {initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-gray-900">
                    <Highlight text={name} query={trimmed} />
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-gray-500">
                    {[c.email, c.phone, `${c.orders_count} ${c.orders_count === 1 ? "order" : "ordrar"}`].filter(Boolean).join(" · ")}
                  </span>
                  {c.field !== "name" && c.field !== "email" && c.matched && (
                    <span className="mt-0.5 block truncate text-xs text-gray-500">
                      <span className="text-gray-400">{FIELD_LABEL[c.field] ?? c.field}: </span>
                      <Highlight text={c.matched} query={trimmed} />
                    </span>
                  )}
                </span>
              </a>
            );
          })}
        </div>
      ),
    products: () =>
      results.products.length > 0 && (
        <div role="group" aria-label="Produkter">
          {groupHeader("Produkter", results.products_total, results.products.length, `/admin/products?q=${enc}`)}
          {results.products.map((p) => {
            const href = `/admin/products/${p.id}`;
            return (
              <a key={p.id} {...optionProps(href)}>
                <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50 text-gray-400">
                  {p.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.image_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <IconProduct size={16} />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-semibold text-gray-900">
                      <Highlight text={p.title} query={trimmed} />
                    </span>
                    {p.status !== "active" && (
                      <span className={`adm-badge ${p.status === "draft" ? "adm-badge-info" : ""}`}>{p.status === "draft" ? "Utkast" : "Arkiverad"}</span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-gray-500">
                    {[
                      p.variant_count > 1 ? `${p.variant_count} varianter` : null,
                      `${p.inventory} i lager`,
                      p.min_price != null ? `från ${money(p.min_price, "SEK")}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {p.field !== "title" && p.matched && (
                    <span className="mt-0.5 block truncate text-xs text-gray-500">
                      <span className="text-gray-400">{FIELD_LABEL[p.field] ?? p.field}: </span>
                      <Highlight text={p.matched} query={trimmed} />
                    </span>
                  )}
                </span>
              </a>
            );
          })}
        </div>
      ),
  };

  return (
    <div className={`p-1.5 transition-opacity ${loading ? "opacity-60" : ""}`}>
      {groupOrder(results).map((g) => (
        <Fragment key={g}>{sections[g]()}</Fragment>
      ))}
    </div>
  );
}

type Group = "orders" | "customers" | "products";

// Orders, customers, products – except that orders matched only through a line item or SKU are a
// side effect of a product search, so the products themselves are listed first then.
const PRODUCT_FIELDS = new Set(["title", "sku", "barcode", "id", "variant", "handle"]);
function groupOrder(results: SearchResults | null): Group[] {
  if (!results) return [];
  const weakOrders = results.orders.length > 0 && (results.orders[0].field === "item" || results.orders[0].field === "sku");
  const strongProducts = results.products.length > 0 && PRODUCT_FIELDS.has(results.products[0].field);
  const order: Group[] = weakOrders && strongProducts ? ["products", "customers", "orders"] : ["orders", "customers", "products"];
  return order.filter((g) => results[g].length > 0);
}

function flatItems(results: SearchResults | null): Item[] {
  if (!results) return [];
  const rows: Record<Group, () => Item[]> = {
    orders: () => results.orders.map((o) => ({ key: `o${o.id}`, href: `/admin/orders/${o.id}` })),
    customers: () => results.customers.map((c) => ({ key: `c${c.id}`, href: `/admin/customers/${c.id}` })),
    products: () => results.products.map((p) => ({ key: `p${p.id}`, href: `/admin/products/${p.id}` })),
  };
  return groupOrder(results).flatMap((g) => rows[g]());
}

/* ------------------------------------------------------------------ shared controller */

function useSearchController(onDone?: () => void) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [recent, setRecent] = useState<string[]>([]);
  const { results, loading, error } = useAdminSearch(query);
  const items = useMemo(() => flatItems(results), [results]);

  useEffect(() => setActiveIndex(-1), [results]);
  useEffect(() => setRecent(readRecent()), []);

  const navigate = useCallback(
    (href: string) => {
      const q = query.trim();
      if (q.length >= 2) pushRecent(q);
      setRecent(readRecent());
      onDone?.();
      router.push(href);
    },
    [query, router, onDone],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i <= 0 ? items.length - 1 : i - 1) : -1));
    } else if (e.key === "Enter") {
      const target = items[activeIndex >= 0 ? activeIndex : 0];
      if (target) {
        e.preventDefault();
        navigate(target.href);
      }
    }
  };

  return { query, setQuery, activeIndex, setActiveIndex, recent, results, loading, error, items, navigate, onKeyDown };
}

/* ------------------------------------------------------------------ desktop: top-bar field */

export function AdminSearchBar() {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const close = useCallback(() => {
    setOpen(false);
    inputRef.current?.blur();
  }, []);
  const s = useSearchController(close);

  // ⌘K / Ctrl+K anywhere, or "/" when not typing in a field, focuses search (as in Shopify).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const typing = target.closest("input, textarea, select, [contenteditable='true']");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        if (window.matchMedia("(min-width: 1024px)").matches) {
          e.preventDefault();
          inputRef.current?.focus();
          inputRef.current?.select();
          setOpen(true);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const [isMac, setIsMac] = useState(true);
  useEffect(() => setIsMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        className={`flex h-9 items-center gap-2 rounded-[10px] border px-3 transition-colors ${
          open ? "border-[#616161] bg-white text-gray-900" : "border-[#4a4a4a] bg-[#303030] text-[#b5b5b5] hover:border-[#616161] hover:bg-[#3a3a3a]"
        }`}
      >
        <IconSearch size={18} className={open ? "text-gray-500" : "text-[#8a8a8a]"} />
        <input
          ref={inputRef}
          value={s.query}
          onChange={(e) => {
            s.setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (s.query) s.setQuery("");
              else close();
              return;
            }
            s.onKeyDown(e);
          }}
          placeholder="Sök"
          aria-label="Sök ordrar, kunder och produkter"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={s.activeIndex >= 0 ? `${listId}-opt-${s.activeIndex}` : undefined}
          className={`adm-bare h-full w-full min-w-0 border-0 bg-transparent text-[13px] outline-none ${open ? "placeholder:text-gray-400" : "placeholder:text-[#b5b5b5]"}`}
          autoComplete="off"
          spellCheck={false}
        />
        {s.loading && <span className="adm-spinner h-3.5 w-3.5 flex-shrink-0 text-gray-400" aria-label="Söker" />}
        {s.query ? (
          <button
            type="button"
            onClick={() => {
              s.setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Rensa sökning"
            className="flex-shrink-0 rounded p-0.5 text-gray-400 hover:text-gray-700"
          >
            <IconX size={16} />
          </button>
        ) : (
          !open && (
            <span className="hidden flex-shrink-0 items-center gap-0.5 xl:flex" aria-hidden>
              <kbd className="adm-kbd">{isMac ? "⌘" : "Ctrl"}</kbd>
              <kbd className="adm-kbd">K</kbd>
            </span>
          )
        )}
      </div>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="Sökresultat"
          className="absolute left-1/2 top-full z-50 mt-2 max-h-[min(70vh,640px)] w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-xl bg-white text-gray-900 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.3),0_0_0_1px_rgba(0,0,0,0.08)]"
        >
          <ResultsPanel
            query={s.query}
            results={s.results}
            loading={s.loading}
            error={s.error}
            activeIndex={s.activeIndex}
            onHover={s.setActiveIndex}
            onNavigate={s.navigate}
            recent={s.recent}
            onPickRecent={(q) => {
              s.setQuery(q);
              inputRef.current?.focus();
            }}
            listId={listId}
          />
          {s.items.length > 0 && (
            <div className="flex items-center gap-3 border-t border-gray-100 px-4 py-2 text-[11px] text-gray-400">
              <span>↑↓ välj</span>
              <span>↵ öppna</span>
              <span>esc stäng</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ mobile: full-screen sheet */

export function AdminSearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const s = useSearchController(onClose);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(t);
      document.body.style.overflow = "";
    };
  }, [open]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex flex-col bg-white lg:hidden" role="dialog" aria-modal="true" aria-label="Sök">
      <div className="flex flex-shrink-0 items-center gap-1 border-b border-gray-200 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label="Stäng sökning" className="adm-btn-icon flex-shrink-0">
          <IconChevronLeft />
        </button>
        <div className="flex h-10 flex-1 items-center gap-2 rounded-[10px] bg-gray-100 px-3">
          <IconSearch size={18} className="flex-shrink-0 text-gray-500" />
          <input
            ref={inputRef}
            value={s.query}
            onChange={(e) => s.setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else s.onKeyDown(e);
            }}
            type="search"
            enterKeyHint="search"
            placeholder="Sök ordrar, kunder, produkter"
            aria-label="Sök ordrar, kunder och produkter"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            className="adm-bare h-full w-full min-w-0 border-0 bg-transparent text-base outline-none placeholder:text-gray-400 [&::-webkit-search-cancel-button]:hidden"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          {s.loading && <span className="adm-spinner h-3.5 w-3.5 flex-shrink-0 text-gray-400" />}
          {s.query && !s.loading && (
            <button
              type="button"
              onClick={() => {
                s.setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Rensa"
              className="flex-shrink-0 p-1 text-gray-400"
            >
              <IconX size={16} />
            </button>
          )}
        </div>
      </div>
      <div id={listId} role="listbox" aria-label="Sökresultat" className="flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
        <ResultsPanel
          query={s.query}
          results={s.results}
          loading={s.loading}
          error={s.error}
          activeIndex={s.activeIndex}
          onHover={() => {}}
          onNavigate={s.navigate}
          recent={s.recent}
          onPickRecent={(q) => s.setQuery(q)}
          listId={listId}
        />
        {s.results && s.items.length > 0 && (
          <div className="grid gap-1 border-t border-gray-100 p-3">
            {s.results.orders_total > s.results.orders.length && (
              <MobileSeeAll
                label={`Alla ${s.results.orders_total} ordrar`}
                onClick={() => s.navigate(`/admin/orders?q=${encodeURIComponent(s.query.trim())}`)}
              />
            )}
            {s.results.customers_total > s.results.customers.length && (
              <MobileSeeAll
                label={`Alla ${s.results.customers_total} kunder`}
                onClick={() => s.navigate(`/admin/customers?q=${encodeURIComponent(s.query.trim())}`)}
              />
            )}
            {s.results.products_total > s.results.products.length && (
              <MobileSeeAll
                label={`Alla ${s.results.products_total} produkter`}
                onClick={() => s.navigate(`/admin/products?q=${encodeURIComponent(s.query.trim())}`)}
              />
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function MobileSeeAll({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-11 items-center justify-between rounded-lg px-3 text-[14px] font-medium text-gray-900 active:bg-gray-100"
    >
      {label}
      <IconArrowRight size={18} className="text-gray-400" />
    </button>
  );
}
