import { redirect } from "next/navigation";
import { getAdminSessionForLayout } from "@/lib/admin/auth";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { applyToFulfillFilter } from "@/lib/admin/orders-filters";
import { AdminShell } from "@/components/admin/admin-shell";
import { isRestrictedRole } from "@/lib/admin/permissions";
import { supabaseService } from "@/lib/supabase/service-client";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // middleware.ts already checks admin_users membership before reaching here too -- this is the
  // second of three layers (middleware, this page-load check, and requireAdmin() re-checked
  // inside every mutating Server Action/route -- see lib/admin/auth.ts), kept even though
  // middleware now covers the same ground, since a single layer is never trusted alone. Uses
  // getAdminSessionForLayout()'s React-cache()-wrapped lookup rather than its own
  // getUser()+admin_users call: when the page below also calls requireAdmin() directly (orders/
  // products/dashboard/etc.), that previously meant 2 separate network round-trips to Supabase
  // Auth plus 2 admin_users queries for the identical question in the SAME render; this makes it 1.
  const { user, adminRow } = await getAdminSessionForLayout();

  let role: "admin" | "staff" | "fulfillment_staff" = "admin";
  let locale: "sv" | "zh" = "sv";
  if (user) {
    if (!adminRow || adminRow.disabled) {
      redirect("/admin/login");
    }
    role = adminRow.role as "admin" | "staff" | "fulfillment_staff";
    locale = (adminRow.locale as "sv" | "zh") ?? "sv";
  }

  // The "Ordrar" badge in the navigation (Shopify's unfulfilled-orders count). A single head-only
  // count query; a failure just hides the badge rather than breaking the whole admin.
  let ordersToFulfill = 0;
  try {
    // Restricted roles read nothing with their own session (migration 0098): the server counts for them.
    const supabase = (isRestrictedRole(role) ? supabaseService : await createAuthServerClient()) as unknown as Awaited<ReturnType<typeof createAuthServerClient>>;
    const { count } = await applyToFulfillFilter(supabase.from("orders").select("id", { count: "exact", head: true }));
    ordersToFulfill = count ?? 0;
  } catch (err) {
    console.error("orders-to-fulfill badge count failed", err);
  }

  // "E-post" badge: unread customer conversations (not shown to fulfillment staff).
  let emailUnread = 0;
  if (!isRestrictedRole(role)) {
    try {
      const supabase = await createAuthServerClient();
      const { count } = await supabase.from("email_conversations").select("id", { count: "exact", head: true }).eq("is_read", false).is("archived_at", null);
      emailUnread = count ?? 0;
    } catch (err) {
      console.error("email unread badge count failed", err);
    }
  }

  return (
    <AdminShell email={user?.email ?? null} role={role} locale={locale} counts={{ ordersToFulfill, emailUnread }}>
      {children}
    </AdminShell>
  );
}
