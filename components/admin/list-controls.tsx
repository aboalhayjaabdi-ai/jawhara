"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { IconSearch, IconX } from "./icons";

/**
 * Shared building blocks for the admin's index pages (orders, products, customers, ...): the URL is
 * the list's state (search, filters, sort, page), so a filtered view survives reload/back and can
 * be shared as a link.
 */

/** Read and patch the current page's query string. Any change resets pagination. */
export function useListParams() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const get = useCallback((key: string) => searchParams.get(key) ?? "", [searchParams]);
  const navigate = useCallback(
    (patch: Record<string, string | null>, { replace = false }: { replace?: boolean } = {}) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
      params.delete("page");
      const qs = params.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      startTransition(() => (replace ? router.replace(url, { scroll: false }) : router.push(url, { scroll: false })));
    },
    [pathname, router, searchParams]
  );
  return { get, navigate, isPending };
}

/**
 * Live search box: updates `?q=` 350ms after the last keystroke (replacing, not pushing, history
 * entries), Enter applies immediately, Esc clears. Follows the URL when it changes underneath
 * (tab click, back button).
 */
export function ListSearchInput({ placeholder, ariaLabel = "Sök", clearLabel = "Rensa sökning", param = "q" }: { placeholder: string; ariaLabel?: string; clearLabel?: string; param?: string }) {
  const { get, navigate, isPending } = useListParams();
  const urlQ = get(param);
  const [q, setQ] = useState(urlQ);
  const lastPushed = useRef(urlQ);

  useEffect(() => {
    if (urlQ !== lastPushed.current) {
      lastPushed.current = urlQ;
      setQ(urlQ);
    }
  }, [urlQ]);

  useEffect(() => {
    const value = q.trim();
    if (value === lastPushed.current.trim()) return;
    const timer = setTimeout(() => {
      lastPushed.current = value;
      navigate({ [param]: value || null }, { replace: true });
    }, 350);
    return () => clearTimeout(timer);
  }, [q, navigate, param]);

  return (
    <div className="relative min-w-0 flex-1">
      <IconSearch size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            lastPushed.current = q.trim();
            navigate({ [param]: q.trim() || null }, { replace: true });
          }
          if (e.key === "Escape" && q) setQ("");
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        enterKeyHint="search"
        autoComplete="off"
        className="adm-input w-full pl-8 pr-8"
      />
      {isPending ? (
        <span className="adm-spinner absolute right-2.5 top-1/2 -translate-y-1/2" aria-hidden />
      ) : (
        q && (
          <button
            type="button"
            onClick={() => setQ("")}
            aria-label={clearLabel}
            className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
          >
            <IconX size={14} />
          </button>
        )
      )}
    </div>
  );
}

export type FilterChip = { key: string; text: string; clear: Record<string, null> };

/** Applied filters as removable chips, plus "Rensa alla" when there are several. */
export function FilterChips({ chips }: { chips: FilterChip[] }) {
  const { navigate } = useListParams();
  if (chips.length === 0) return null;
  const all = Object.assign({}, ...chips.map((c) => c.clear)) as Record<string, null>;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 px-3 py-2">
      {chips.map((c) => (
        <span key={c.key} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-gray-300 bg-white py-0.5 pl-2 pr-0.5 text-xs font-medium text-gray-800">
          <span className="truncate">{c.text}</span>
          <button type="button" onClick={() => navigate(c.clear)} aria-label={`Ta bort filter ${c.text}`} className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900">
            <IconX size={12} />
          </button>
        </span>
      ))}
      {chips.length > 1 && (
        <button type="button" onClick={() => navigate(all)} className="adm-btn-plain px-1.5 text-xs">
          Rensa alla
        </button>
      )}
    </div>
  );
}

/** A labelled select that writes one query parameter. */
export function FilterSelect({ label, param, options, allLabel = "Alla", disabled }: { label: string; param: string; options: readonly (readonly [string, string])[]; allLabel?: string; disabled?: boolean }) {
  const { get, navigate } = useListParams();
  return (
    <label className="block">
      <span className="adm-label">{label}</span>
      <select value={get(param)} onChange={(e) => navigate({ [param]: e.target.value || null })} disabled={disabled} className="adm-select w-full">
        <option value="">{allLabel}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Sort select writing `sort` + `dir` (default values are left out of the URL). */
export function SortSelect({ options, defaultValue, className = "adm-select w-auto" }: { options: readonly (readonly [string, string])[]; defaultValue: string; className?: string }) {
  const { get, navigate } = useListParams();
  const [defSort, defDir] = defaultValue.split(":");
  const value = `${get("sort") || defSort}:${get("dir") || defDir}`;
  return (
    <select
      value={value}
      aria-label="Sortera"
      onChange={(e) => {
        const [sort, dir] = e.target.value.split(":");
        navigate({ sort: sort === defSort ? null : sort, dir: dir === defDir ? null : dir });
      }}
      className={className}
    >
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

/* ------------------------------------------------------------------ selection + bulk bar */

/** Row selection for a list page; drops ids that leave the list (page/filter change). */
export function useSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const key = useMemo(() => ids.join(","), [ids]);
  useEffect(() => {
    const present = new Set(key.split(","));
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => present.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [key]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const allSelected = ids.length > 0 && selected.size === ids.length;
  return {
    selected,
    toggle,
    setAll: (on: boolean) => setSelected(on ? new Set(ids) : new Set()),
    clear: () => setSelected(new Set()),
    allSelected,
    someSelected: selected.size > 0 && !allSelected,
  };
}

/** Header checkbox with the indeterminate state. */
export function SelectAllCheckbox({ all, some, onChange, label = "Markera alla", className = "h-4 w-4" }: { all: boolean; some: boolean; onChange: (on: boolean) => void; label?: string; className?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={all}
      ref={(el) => {
        if (el) el.indeterminate = some;
      }}
      onChange={(e) => onChange(e.target.checked)}
      className={className}
    />
  );
}

/** Dark action bar pinned to the bottom of the screen while rows are selected. */
export function BulkBar({ count, label = "valda", onClear, clearLabel = "Avmarkera", children }: { count: number; label?: string; onClear: () => void; clearLabel?: string; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pl-[var(--adm-sidebar-w,15rem)]">
      <div role="toolbar" aria-label="Massåtgärder" className="flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-xl bg-[#1a1a1a] p-2 pl-3 text-[13px] text-white shadow-2xl">
        <span className="mr-auto font-medium">
          {count} {label}
        </span>
        {children}
        <button type="button" onClick={onClear} aria-label={clearLabel} title={clearLabel} className="flex h-8 w-8 items-center justify-center rounded-md text-gray-300 hover:bg-white/10 hover:text-white">
          <IconX size={18} />
        </button>
      </div>
    </div>
  );
}

/** "N items · Välj/Klar" strip above a phone card list, with select-all while selecting. */
export function MobileSelectStrip({
  selecting,
  onToggleSelecting,
  total,
  noun,
  selection,
  selectLabel = "Välj",
  doneLabel = "Klar",
  selectAllLabel = "Markera alla",
  selectedLabel = "valda",
}: {
  selecting: boolean;
  onToggleSelecting: () => void;
  total: number;
  noun: string;
  selection: ReturnType<typeof useSelection>;
  selectLabel?: string;
  doneLabel?: string;
  selectAllLabel?: string;
  selectedLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2 text-[13px]">
      {selecting ? (
        <label className="flex min-h-[2.25rem] items-center gap-2.5 font-medium text-gray-700">
          <SelectAllCheckbox all={selection.allSelected} some={selection.someSelected} onChange={selection.setAll} className="h-5 w-5" label={selectAllLabel} />
          {selection.selected.size > 0 ? `${selection.selected.size} ${selectedLabel}` : selectAllLabel}
        </label>
      ) : (
        <span className="text-gray-500">
          {total} {noun}
        </span>
      )}
      <button type="button" onClick={onToggleSelecting} className="adm-btn-plain min-h-[2.25rem] px-1">
        {selecting ? doneLabel : selectLabel}
      </button>
    </div>
  );
}

/** Rows clickable as a whole (except their own controls); Ctrl/Cmd-click opens a new tab. */
export function rowClickHandler(router: { push: (href: string) => void }, href: string) {
  return (e: React.MouseEvent) => {
    if (e.target instanceof Element && e.target.closest("a, button, input, label, select, textarea")) return;
    if (e.metaKey || e.ctrlKey) window.open(href, "_blank");
    else router.push(href);
  };
}
