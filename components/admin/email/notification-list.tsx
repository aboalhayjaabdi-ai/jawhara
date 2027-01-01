"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { markNotificationsRead } from "@/app/admin/(authenticated)/email/actions";
import { toast } from "@/components/admin/confirm-dialog";

type N = { id: string; kind: string; priority: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string };

const TONE: Record<string, string> = { urgent: "adm-badge adm-badge-critical", high: "adm-badge adm-badge-warning", normal: "adm-badge", low: "adm-badge" };
const LABEL: Record<string, string> = { urgent: "Brådskande", high: "Hög", normal: "Normal", low: "Låg" };

export function NotificationList({ items }: { items: N[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const unread = items.filter((n) => !n.read_at);
  return (
    <section className="adm-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 md:px-5">
        <h2 className="adm-card-title">Notifikationer</h2>
        {unread.length > 0 && (
          <button
            type="button"
            className="adm-btn adm-btn-sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await markNotificationsRead();
                if (!r.ok) toast(r.error, { error: true });
                router.refresh();
              })
            }
          >
            Markera alla som lästa
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-gray-500">Inga notifikationer.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100">
          {items.map((n) => (
            <li key={n.id} className={`px-4 py-3 md:px-5 ${n.read_at ? "" : "bg-gray-50"}`}>
              <div className="flex flex-wrap items-center gap-2">
                {!n.read_at && <span className="h-2 w-2 rounded-full bg-gray-900" aria-label="Oläst" />}
                <span className={TONE[n.priority] ?? "adm-badge"}>{LABEL[n.priority] ?? n.priority}</span>
                {n.link ? (
                  <Link href={n.link} prefetch={false} className="min-w-0 break-words text-[13px] font-semibold text-gray-900 hover:underline">
                    {n.title}
                  </Link>
                ) : (
                  <span className="min-w-0 break-words text-[13px] font-semibold text-gray-900">{n.title}</span>
                )}
                <span className="ml-auto text-xs text-gray-500">{new Date(n.created_at).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" })}</span>
              </div>
              {n.body && <p className="mt-1 line-clamp-2 whitespace-pre-line break-words text-xs text-gray-600">{n.body}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
