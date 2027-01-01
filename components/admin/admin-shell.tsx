"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import type { AdminLocale, AdminRole } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { getAdminNav, activeNavHref, isSectionOpen, activeNavLabel, type AdminNavItem } from "./admin-nav";
import { AdminSearchBar, AdminSearchSheet } from "./admin-search";
import { IconMenu, IconSearch, IconX, IconLogout, IconChevronLeft, IconChevronRight, IconExternal } from "./icons";
import { isRestrictedRole } from "@/lib/admin/permissions";

type BadgeCounts = { ordersToFulfill: number; emailUnread?: number };

const ROLE_LABEL: Record<AdminRole, string> = { admin: "Administratör", staff: "Personal", fulfillment_staff: "Lager & frakt" };

function initials(email: string | null): string {
  if (!email) return "?";
  const local = email.split("@")[0];
  const parts = local.split(/[._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || local.slice(0, 2).toUpperCase();
}

/* ------------------------------------------------------------------ navigation list */

function NavList({
  role,
  locale,
  counts,
  collapsed = false,
  onNavigate,
  size = "desktop",
}: {
  role: AdminRole;
  locale: AdminLocale;
  counts: BadgeCounts;
  collapsed?: boolean;
  onNavigate?: () => void;
  size?: "desktop" | "mobile";
}) {
  const pathname = usePathname();
  const nav = getAdminNav(role, locale);
  const active = activeNavHref(pathname, nav);
  const rowH = size === "mobile" ? "min-h-[44px]" : "min-h-[32px]";

  const renderItem = (item: AdminNavItem) => {
    const open = isSectionOpen(item, active);
    const selfActive = active === item.href;
    const Icon = item.icon;
    const count = item.badgeKey ? counts[item.badgeKey] ?? 0 : 0;
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          prefetch={false}
          onClick={onNavigate}
          title={collapsed ? item.label : undefined}
          aria-current={selfActive ? "page" : undefined}
          className={`group flex ${rowH} items-center gap-2.5 rounded-lg px-2 text-[13px] font-semibold transition-colors ${
            open ? "bg-[#303030] text-white" : "text-[#e3e3e3] hover:bg-[#2a2a2a] hover:text-white"
          } ${collapsed ? "justify-center" : ""}`}
        >
          <Icon size={20} className={`flex-shrink-0 ${open ? "text-white" : "text-[#b5b5b5] group-hover:text-[#e3e3e3]"}`} />
          {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
          {!collapsed && count > 0 && (
            <span className="min-w-[1.375rem] rounded-md bg-[#4a4a4a] px-1.5 text-center text-[11px] font-semibold leading-5 text-white" aria-label={`${count} att fulfill`}>
              {count}
            </span>
          )}
          {collapsed && count > 0 && <span className="sr-only">{count} att fulfill</span>}
        </Link>
        {!collapsed && open && item.children && item.children.length > 0 && (
          <ul className="mb-1 mt-0.5 space-y-px">
            {item.children.map((child) => {
              const childActive = active === child.href;
              return (
                <li key={child.href}>
                  <Link
                    href={child.href}
                    prefetch={false}
                    onClick={onNavigate}
                    aria-current={childActive ? "page" : undefined}
                    className={`flex ${rowH} items-center rounded-lg pl-[38px] pr-2 text-[13px] transition-colors ${
                      childActive ? "font-semibold text-white" : "font-medium text-[#b5b5b5] hover:bg-[#2a2a2a] hover:text-white"
                    }`}
                  >
                    {child.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  return (
    <nav aria-label="Huvudmeny" className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto overscroll-contain px-2 py-2 [scrollbar-color:#4a4a4a_transparent] [scrollbar-width:thin]">
        {nav.groups.map((group, gi) => (
          <div key={gi} className={gi > 0 ? "mt-4" : ""}>
            {group.title && !collapsed && (
              <div className="mb-1 flex items-center gap-1 px-2 text-xs font-semibold text-[#b5b5b5]">
                {group.title}
                <IconChevronRight size={14} />
              </div>
            )}
            {group.title && collapsed && <div className="mx-2 mb-2 border-t border-[#303030]" />}
            <ul className="space-y-px">{group.items.map(renderItem)}</ul>
          </div>
        ))}
      </div>
      {nav.settings && <ul className="flex-shrink-0 space-y-px px-2 pb-2">{renderItem(nav.settings)}</ul>}
    </nav>
  );
}

/* ------------------------------------------------------------------ user menu */

function UserMenu({ email, role, locale }: { email: string | null; role: AdminRole; locale: AdminLocale }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    function onDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Kontomeny"
        className="flex h-9 items-center gap-2 rounded-lg px-1 text-[13px] font-medium text-[#e3e3e3] hover:bg-[#303030] lg:pr-2.5"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#36b37e] text-[11px] font-bold text-white">{initials(email)}</span>
        <span className="hidden max-w-[180px] truncate xl:block">{email?.split("@")[0]}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-xl bg-white py-1.5 text-gray-900 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.3),0_0_0_1px_rgba(0,0,0,0.08)]">
          <div className="border-b border-gray-100 px-3.5 pb-2.5 pt-1.5">
            <div className="truncate text-[13px] font-semibold">{email}</div>
            <div className="text-xs text-gray-500">{ROLE_LABEL[role]}</div>
          </div>
          {!isRestrictedRole(role) && (
            <a href="/" target="_blank" rel="noreferrer" role="menuitem" className="mx-1.5 mt-1.5 flex items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] hover:bg-gray-100">
              <IconExternal size={18} className="text-gray-500" />
              Visa webbutiken
            </a>
          )}
          <form action="/admin/signout" method="POST" className="mx-1.5">
            <button type="submit" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13px] hover:bg-gray-100">
              <IconLogout size={18} className="text-gray-500" />
              {t(locale, "nav.signOut")}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ route progress bar */

function RouteProgressInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A same-origin link click starts the bar; the URL actually changing finishes it.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      const url = new URL(href, location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith("/admin")) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setState("loading");
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    setState((s) => (s === "loading" ? "done" : s));
  }, [pathname, searchParams]);

  useEffect(() => {
    if (state !== "done") return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 250);
  }, [state]);

  if (state === "idle") return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-0.5 overflow-hidden" aria-hidden>
      <div
        className={`h-full bg-[#2c6ecb] transition-all ${state === "done" ? "w-full opacity-0 duration-200" : "w-2/3 duration-[2500ms] ease-out"}`}
        style={{ transitionProperty: "width, opacity" }}
      />
    </div>
  );
}

function RouteProgress() {
  return (
    <Suspense fallback={null}>
      <RouteProgressInner />
    </Suspense>
  );
}

/* ------------------------------------------------------------------ shell */

const COLLAPSE_KEY = "jawhara-admin-sidebar-collapsed";

export function AdminShell({
  email,
  role,
  locale,
  counts,
  children,
}: {
  email: string | null;
  role: AdminRole;
  locale: AdminLocale;
  counts: BadgeCounts;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const canSearch = !isRestrictedRole(role);
  const nav = getAdminNav(role, locale);
  const title = activeNavLabel(activeNavHref(pathname, nav), nav) ?? "Jawhara";

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {}
  }, []);
  const toggleCollapsed = () =>
    setCollapsed((v) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, v ? "0" : "1");
      } catch {}
      return !v;
    });

  useEffect(() => {
    setDrawerOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  return (
    <div className="min-h-screen" style={{ ["--adm-sidebar-w" as string]: collapsed ? "60px" : "15rem" }}>
      <RouteProgress />
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow">
        Hoppa till innehåll
      </a>

      {/* ---------------- top bar (all sizes) ---------------- */}
      <header className="sticky top-0 z-40 bg-[#1a1a1a] pt-[env(safe-area-inset-top)] text-white">
        <div className="flex h-14 items-center gap-2 px-2 sm:px-3 lg:h-[56px] lg:gap-4 lg:px-4">
          {/* mobile: menu button */}
          <button type="button" onClick={() => setDrawerOpen(true)} aria-label={t(locale, "nav.openMenu")} className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg text-[#e3e3e3] hover:bg-[#303030] lg:hidden">
            <IconMenu size={22} />
          </button>

          <Link href={isRestrictedRole(role) ? "/admin/orders" : "/admin"} prefetch={false} className="hidden flex-shrink-0 items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-[#303030] lg:flex lg:w-[216px]">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white font-serif text-[15px] font-medium text-[#1a1a1a]">J</span>
            <span className="font-serif text-[17px] tracking-tight text-white">Jawhara</span>
          </Link>

          {/* mobile: current section title */}
          <div className="min-w-0 flex-1 truncate text-[15px] font-semibold lg:hidden">{title}</div>

          {/* desktop: search, centered */}
          <div className="hidden min-w-0 flex-1 justify-center lg:flex">
            {canSearch && (
              <div className="w-full max-w-[600px]">
                <AdminSearchBar />
              </div>
            )}
          </div>

          <div className="flex flex-shrink-0 items-center gap-1 lg:w-[216px] lg:justify-end">
            {canSearch && (
              <button type="button" onClick={() => setSearchOpen(true)} aria-label="Sök" className="flex h-10 w-10 items-center justify-center rounded-lg text-[#e3e3e3] hover:bg-[#303030] lg:hidden">
                <IconSearch size={22} />
              </button>
            )}
            <UserMenu email={email} role={role} locale={locale} />
          </div>
        </div>
      </header>

      <div className="flex lg:bg-[#1a1a1a]">
        {/* ---------------- desktop sidebar ---------------- */}
        <aside
          className={`sticky top-14 hidden h-[calc(100vh-3.5rem)] flex-shrink-0 flex-col bg-[#1a1a1a] transition-[width] duration-150 lg:flex ${collapsed ? "w-[60px]" : "w-60"}`}
        >
          <NavList role={role} locale={locale} counts={counts} collapsed={collapsed} />
          <div className="flex-shrink-0 border-t border-[#303030] px-2 py-2">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? "Expandera menyn" : "Fäll ihop menyn"}
              title={collapsed ? "Expandera menyn" : "Fäll ihop menyn"}
              className={`flex h-8 w-full items-center gap-2 rounded-lg px-2 text-xs font-medium text-[#8a8a8a] hover:bg-[#2a2a2a] hover:text-[#e3e3e3] ${collapsed ? "justify-center" : ""}`}
            >
              {collapsed ? <IconChevronRight size={18} /> : <IconChevronLeft size={18} />}
              {!collapsed && "Fäll ihop"}
            </button>
          </div>
        </aside>

        {/* ---------------- content ---------------- */}
        <main id="admin-main" className="min-w-0 flex-1 bg-[#f1f1f1] lg:min-h-[calc(100vh-3.5rem)] lg:rounded-tl-xl">
          <div className="px-3 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-5 sm:pt-5 lg:px-8 lg:pb-12 lg:pt-6">{children}</div>
        </main>
      </div>

      {/* ---------------- mobile drawer ---------------- */}
      <div
        className={`fixed inset-0 z-[60] bg-black/50 transition-opacity duration-200 lg:hidden ${drawerOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Meny"
        aria-hidden={!drawerOpen}
        className={`fixed inset-y-0 left-0 z-[61] flex w-[min(320px,86vw)] flex-col bg-[#1a1a1a] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl transition-transform duration-200 ease-out lg:hidden ${
          drawerOpen ? "translate-x-0" : "pointer-events-none -translate-x-full"
        }`}
      >
        <div className="flex h-14 flex-shrink-0 items-center justify-between px-3">
          <div className="flex items-center gap-2 px-1">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white font-serif text-[15px] font-medium text-[#1a1a1a]">J</span>
            <span className="font-serif text-[17px] text-white">Jawhara</span>
          </div>
          <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Stäng meny" className="flex h-10 w-10 items-center justify-center rounded-lg text-[#b5b5b5] hover:bg-[#303030] hover:text-white">
            <IconX size={22} />
          </button>
        </div>
        {drawerOpen && <NavList role={role} locale={locale} counts={counts} size="mobile" onNavigate={() => setDrawerOpen(false)} />}
        <div className="flex flex-shrink-0 items-center gap-3 border-t border-[#303030] px-4 py-3">
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-[#36b37e] text-xs font-bold text-white">{initials(email)}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-[#e3e3e3]">{email}</div>
            <div className="text-xs text-[#8a8a8a]">{ROLE_LABEL[role]}</div>
          </div>
          <form action="/admin/signout" method="POST">
            <button type="submit" aria-label={t(locale, "nav.signOut")} title={t(locale, "nav.signOut")} className="flex h-10 w-10 items-center justify-center rounded-lg text-[#b5b5b5] hover:bg-[#303030] hover:text-white">
              <IconLogout size={20} />
            </button>
          </form>
        </div>
      </div>

      {canSearch && <AdminSearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
