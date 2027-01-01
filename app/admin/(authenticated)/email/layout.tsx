import type { ReactNode } from "react";
import { requireFullAdminSession } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { EmailSubnav } from "@/components/admin/email/email-subnav";

export const dynamic = "force-dynamic";

export default async function EmailLayout({ children }: { children: ReactNode }) {
  await requireFullAdminSession();
  const [{ count: unread }, { count: drafts }] = await Promise.all([
    supabaseService.from("email_conversations").select("id", { count: "exact", head: true }).eq("is_read", false).is("archived_at", null),
    supabaseService.from("ai_reply_drafts").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
  ]);
  return (
    <div className="adm-page-wide">
      <EmailSubnav unread={unread ?? 0} drafts={drafts ?? 0} />
      {children}
    </div>
  );
}
