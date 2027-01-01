"use server";

import { supabaseService } from "@/lib/supabase/service-client";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type PasswordResetResult = { ok: true } | { ok: false; error: string };

/** "Glömt lösenord?" on /admin/login. Sends Supabase's password-recovery email, but only to an
 * active (not disabled) admin_users account: a customer or unknown address gets no email. The
 * answer is the same whether or not the address belongs to an admin, so the form can't be used to
 * find out which addresses have admin access. Supabase's own rate limit on recovery emails applies.
 *
 * The link lands on /admin/reset-password, the same page staff invites already use (so the
 * redirect URL is already allowed in Supabase Auth). The service client uses supabase-js's default
 * implicit flow, so the link carries "#access_token=...&type=recovery", which is what that page
 * reads. */
export async function requestAdminPasswordReset(email: string): Promise<PasswordResetResult> {
  const trimmed = (email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(trimmed)) return { ok: false, error: "Ange en giltig e-postadress." };

  try {
    const { data: admins } = await supabaseService.from("admin_users").select("auth_user_id").eq("disabled", false);

    let isActiveAdmin = false;
    for (const row of admins ?? []) {
      const { data } = await supabaseService.auth.admin.getUserById(row.auth_user_id);
      if (data.user?.email?.toLowerCase() === trimmed) {
        isActiveAdmin = true;
        break;
      }
    }

    if (isActiveAdmin) {
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://jawhara.se";
      const { error } = await supabaseService.auth.resetPasswordForEmail(trimmed, {
        redirectTo: `${siteUrl}/admin/reset-password`,
      });
      if (error) console.error("[admin password reset] resetPasswordForEmail failed:", error.message);
    }
  } catch (err) {
    console.error("[admin password reset] failed:", err);
  }

  return { ok: true };
}
