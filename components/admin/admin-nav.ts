import type { ComponentType } from "react";
import type { AdminLocale, AdminRole } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import {
  IconHome,
  IconOrders,
  IconProduct,
  IconCustomer,
  IconDiscount,
  IconStar,
  IconContent,
  IconAnalytics,
  IconStore,
  IconSettings,
  IconEmail,
} from "./icons";

export type AdminNavChild = { href: string; label: string };
export type AdminNavItem = {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  /** Shown indented under the parent while the parent's section is open (Shopify-style). */
  children?: AdminNavChild[];
  /** Extra path prefixes that belong to this section without being listed as a child. */
  match?: string[];
  badgeKey?: "ordersToFulfill" | "emailUnread";
};
export type AdminNavGroup = { title?: string; items: AdminNavItem[] };

// Only pages that genuinely exist and work today, grouped the way Shopify's admin groups them.
// Every page from the old flat list is still here: sub-pages sit under the section they belong to.
const FULL_NAV: AdminNavGroup[] = [
  {
    items: [
      { href: "/admin", label: "Startsida", icon: IconHome, children: [{ href: "/admin/kostnader", label: "Kostnader" }] },
      {
        href: "/admin/orders",
        label: "Ordrar",
        icon: IconOrders,
        badgeKey: "ordersToFulfill",
        children: [
          { href: "/admin/orders/sparning", label: "Spårningsnummer" },
          { href: "/admin/forseningar", label: "Förseningar" },
        ],
        match: ["/admin/print"],
      },
      {
        href: "/admin/products",
        label: "Produkter",
        icon: IconProduct,
        children: [
          { href: "/admin/collections", label: "Kollektioner" },
          { href: "/admin/products/inventory", label: "Lager" },
          { href: "/admin/product-templates", label: "Produktmallar" },
        ],
      },
      { href: "/admin/customers", label: "Kunder", icon: IconCustomer },
      { href: "/admin/discounts", label: "Rabatter", icon: IconDiscount },
      { href: "/admin/reviews", label: "Recensioner", icon: IconStar },
      {
        href: "/admin/email",
        label: "E-post",
        icon: IconEmail,
        badgeKey: "emailUnread",
        children: [
          { href: "/admin/email/inkorg", label: "Inkorg" },
          { href: "/admin/email/godkannande", label: "Godkännande" },
          { href: "/admin/email/automatiseringar", label: "Automatiseringar" },
          { href: "/admin/email/mallar", label: "Mallar" },
          { href: "/admin/email/varukorgar", label: "Varukorgar" },
          { href: "/admin/email/historik", label: "Historik" },
          { href: "/admin/email/installningar", label: "Inställningar" },
        ],
        match: ["/admin/email-templates"],
      },
      { href: "/admin/content", label: "Innehåll", icon: IconContent },
      { href: "/admin/analytics", label: "Analysverktyg", icon: IconAnalytics },
    ],
  },
  {
    title: "Försäljningskanaler",
    items: [
      {
        href: "/admin/storefront",
        label: "Webbutik",
        icon: IconStore,
        children: [
          { href: "/admin/storefront/menus", label: "Menyer" },
          { href: "/admin/storefront/history", label: "Versionshistorik" },
        ],
      },
    ],
  },
];

const SETTINGS_ITEM: AdminNavItem = {
  href: "/admin/settings",
  label: "Inställningar",
  icon: IconSettings,
  children: [
    { href: "/admin/staff", label: "Personal" },
    { href: "/admin/security", label: "Säkerhet" },
    { href: "/admin/audit-log", label: "Aktivitetslogg" },
  ],
};

/**
 * The restricted "fulfillment_staff" role (see lib/admin/permissions.ts) only ever reaches
 * Orders + Products -- every other entry is unreachable for it and must not even be offered as a
 * link. Labels follow the account's own language preference.
 */
export function getAdminNav(role: AdminRole, locale: AdminLocale): { groups: AdminNavGroup[]; settings: AdminNavItem | null } {
  if (role !== "fulfillment_staff") return { groups: FULL_NAV, settings: SETTINGS_ITEM };
  return {
    groups: [
      {
        items: [
          {
            href: "/admin/orders",
            label: t(locale, "nav.orders"),
            icon: IconOrders,
            badgeKey: "ordersToFulfill",
            children: [{ href: "/admin/orders/sparning", label: t(locale, "tracking.nav") }],
          },
          { href: "/admin/products", label: t(locale, "nav.products"), icon: IconProduct },
        ],
      },
    ],
    settings: null,
  };
}

function matches(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The most specific nav href (parent or child) the current path belongs to. */
export function activeNavHref(pathname: string, nav: { groups: AdminNavGroup[]; settings: AdminNavItem | null }): string | null {
  let best: string | null = null;
  const consider = (href: string) => {
    if (matches(pathname, href) && (!best || href.length > best.length)) best = href;
  };
  const items = [...nav.groups.flatMap((g) => g.items), ...(nav.settings ? [nav.settings] : [])];
  for (const item of items) {
    consider(item.href);
    for (const m of item.match ?? []) if (matches(pathname, m)) consider(item.href);
    for (const child of item.children ?? []) consider(child.href);
  }
  return best;
}

/** Whether a top-level item's section (itself or any of its children) is the current page. */
export function isSectionOpen(item: AdminNavItem, active: string | null): boolean {
  if (!active) return false;
  return active === item.href || (item.children ?? []).some((c) => c.href === active);
}

/** Page title for the mobile top bar: the active child's or section's label. */
export function activeNavLabel(active: string | null, nav: { groups: AdminNavGroup[]; settings: AdminNavItem | null }): string | null {
  if (!active) return null;
  const items = [...nav.groups.flatMap((g) => g.items), ...(nav.settings ? [nav.settings] : [])];
  for (const item of items) {
    if (item.href === active) return item.label;
    const child = item.children?.find((c) => c.href === active);
    if (child) return child.label;
  }
  return null;
}
