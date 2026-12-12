"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS: Array<{ href: string; label: string; badge?: "unread" | "drafts" }> = [
  { href: "/admin/email", label: "Översikt" },
  { href: "/admin/email/inkorg", label: "Inkorg", badge: "unread" },
  { href: "/admin/email/godkannande", label: "Godkännande", badge: "drafts" },
  { href: "/admin/email/claude", label: "Claude" },
  { href: "/admin/email/automatiseringar", label: "Automatiseringar" },
  { href: "/admin/email/mallar", label: "Mallar" },
  { href: "/admin/email/varukorgar", label: "Varukorgar" },
  { href: "/admin/email/historik", label: "Historik" },
  { href: "/admin/email/installningar", label: "Inställningar" },
];

/** Section navigation. Wraps onto two lines on narrow screens instead of scrolling sideways. */
export function EmailSubnav({ unread, drafts }: { unread: number; drafts: number }) {
  const pathname = usePathname();
  const active = ITEMS.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="E-post" className="mb-4 flex flex-wrap gap-1.5">
      {ITEMS.map((i) => {
        const count = i.badge === "unread" ? unread : i.badge === "drafts" ? drafts : 0;
        const on = active === i.href;
        return (
          <Link
            key={i.href}
            href={i.href}
            prefetch={false}
            aria-current={on ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors ${on ? "bg-[#303030] text-white" : "bg-white text-gray-700 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.1)] hover:bg-gray-50"}`}
          >
            {i.label}
            {count > 0 && <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${on ? "bg-white/20" : "bg-gray-900 text-white"}`}>{count > 99 ? "99+" : count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
