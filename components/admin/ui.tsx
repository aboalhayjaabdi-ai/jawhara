import Link from "next/link";
import type { ReactNode } from "react";
import { IconChevronLeft, IconChevronRight, IconAlert, IconCheck, IconInfo } from "./icons";

/**
 * Shared admin building blocks (server-component safe -- no client state). Pages compose these
 * instead of re-typing the same Tailwind strings, so headers, cards, badges, empty states and
 * pagination look and behave the same in every section. Styling lives in app/admin/admin.css.
 */

export function cx(...parts: unknown[]): string {
  return parts.filter((p) => typeof p === "string" && p).join(" ");
}

/* ------------------------------------------------------------------ Page header */

export function PageHeader({
  title,
  backHref,
  backLabel = "Tillbaka",
  badges,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode;
  backHref?: string;
  backLabel?: string;
  badges?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-1.5">
        {backHref && (
          <Link href={backHref} aria-label={backLabel} title={backLabel} className="adm-btn-icon -ml-1.5 mt-[-2px] flex-shrink-0">
            <IconChevronLeft />
          </Link>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="adm-page-title break-words">{title}</h1>
            {badges}
          </div>
          {subtitle && <div className="mt-0.5 text-[13px] text-gray-500">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Card */

export function Card({
  title,
  actions,
  children,
  padded = true,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  padded?: boolean;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cx("adm-card", className)}>
      {(title || actions) && (
        <div className={cx("flex items-center justify-between gap-3", padded ? "px-4 pt-4 md:px-5" : "adm-card-header")}>
          {title && <h2 className="adm-card-title">{title}</h2>}
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cx(padded && "adm-card-pad", padded && (title || actions) && "pt-3", bodyClassName)}>{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ Badge */

export type BadgeTone = "success" | "warning" | "critical" | "info" | "neutral" | "dark";

export function Badge({ tone = "neutral", dot = false, children, className }: { tone?: BadgeTone; dot?: boolean; children: ReactNode; className?: string }) {
  return <span className={cx("adm-badge", tone !== "neutral" && `adm-badge-${tone}`, dot && "adm-badge-dot", className)}>{children}</span>;
}

/* ------------------------------------------------------------------ Empty state */

export function EmptyState({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500">{icon}</div>}
      <div className="text-sm font-semibold text-gray-900">{title}</div>
      {description && <div className="mt-1 max-w-sm text-[13px] text-gray-500">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Pagination */

export function Pagination({ prevHref, nextHref, label }: { prevHref?: string | null; nextHref?: string | null; label?: ReactNode }) {
  if (!prevHref && !nextHref) return null;
  return (
    <nav aria-label="Sidnumrering" className="mt-4 flex items-center justify-center gap-3">
      <div className="inline-flex overflow-hidden rounded-lg shadow-[inset_0_-1px_0_0_#b5b5b5,inset_0_0_0_1px_rgba(0,0,0,0.1)]">
        {prevHref ? (
          <Link href={prevHref} aria-label="Föregående sida" className="flex h-9 w-10 items-center justify-center bg-white text-gray-700 hover:bg-gray-50">
            <IconChevronLeft />
          </Link>
        ) : (
          <span aria-hidden className="flex h-9 w-10 items-center justify-center bg-white text-gray-300">
            <IconChevronLeft />
          </span>
        )}
        <span className="w-px bg-gray-200" aria-hidden />
        {nextHref ? (
          <Link href={nextHref} aria-label="Nästa sida" className="flex h-9 w-10 items-center justify-center bg-white text-gray-700 hover:bg-gray-50">
            <IconChevronRight />
          </Link>
        ) : (
          <span aria-hidden className="flex h-9 w-10 items-center justify-center bg-white text-gray-300">
            <IconChevronRight />
          </span>
        )}
      </div>
      {label && <span className="text-[13px] text-gray-500">{label}</span>}
    </nav>
  );
}

/** Builds a pagination href from the current search params, replacing only `page`. */
export function pageHref(basePath: string, sp: Record<string, string | string[] | undefined>, page: number): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k === "page") continue;
    const value = Array.isArray(v) ? v[0] : v;
    if (value) params.set(k, value);
  }
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/* ------------------------------------------------------------------ Banner */

export function Banner({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: "info" | "success" | "warning" | "critical";
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = tone === "success" ? IconCheck : tone === "info" ? IconInfo : IconAlert;
  return (
    <div role={tone === "critical" ? "alert" : "status"} className={cx("adm-banner flex", `adm-banner-${tone}`, className)}>
      <Icon className="mt-px flex-shrink-0" size={18} />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cx(title && "mt-0.5")}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Description list row */

export function InfoRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-[13px]">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-900">{children}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ Index tabs (saved views) */

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Shopify-style view tabs above an index table. Each tab is a fixed set of query params; a tab is
 * active when the `match` params equal its own. Switching keeps the `keep` params (search text,
 * sort) and resets every other filter.
 */
export function IndexTabs({
  basePath,
  sp,
  tabs,
  match,
  keep = ["q", "sort", "dir"],
  label,
}: {
  basePath: string;
  sp: SP;
  tabs: { label: string; params: { [key: string]: string | undefined } }[];
  match: string[];
  keep?: string[];
  label: string;
}) {
  return (
    <nav className="adm-tabs border-b border-gray-200" aria-label={label}>
      {tabs.map((tab) => {
        const next = new URLSearchParams();
        for (const k of keep) if (first(sp[k])) next.set(k, first(sp[k]));
        for (const [k, v] of Object.entries(tab.params)) if (v) next.set(k, v);
        const qs = next.toString();
        const active = match.every((k) => first(sp[k]) === (tab.params[k] ?? ""));
        return (
          <Link key={tab.label} href={qs ? `${basePath}?${qs}` : basePath} prefetch={false} aria-current={active ? "page" : undefined} className="adm-tab">
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ ResourceList */

/**
 * A card of clickable rows for short index pages (content pages, templates, ...): title + meta on
 * the left, a badge/value on the right. Works the same on every width, so no table to squeeze.
 */
export function ResourceList({
  items,
  empty,
  className,
}: {
  items: { key: string; href: string; title: ReactNode; meta?: ReactNode; aside?: ReactNode; icon?: ReactNode }[];
  empty?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx("adm-card overflow-hidden", className)}>
      {items.length === 0 ? (
        empty ?? <p className="px-4 py-10 text-center text-[13px] text-gray-500">Inget här ännu.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {items.map((it) => (
            <li key={it.key}>
              <Link href={it.href} prefetch={false} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 active:bg-gray-50">
                {it.icon}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-gray-900">{it.title}</div>
                  {it.meta && <div className="truncate text-xs text-gray-600">{it.meta}</div>}
                </div>
                {it.aside && <div className="flex flex-shrink-0 items-center gap-2 text-[13px] text-gray-600">{it.aside}</div>}
                <IconChevronRight size={16} className="flex-shrink-0 text-gray-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
