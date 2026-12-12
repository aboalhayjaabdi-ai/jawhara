import { NextRequest, NextResponse } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { verifyToken } from "@/lib/email/system/links";

/**
 * Abandoned-cart link from a reminder e-mail. Restores the customer's own Shopify checkout (its
 * recovery URL never appears in the e-mail itself) and records the click, which is what attributes
 * a later purchase to the reminder. An invalid/expired link or a completed cart goes to the shop.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const home = new URL("/", req.nextUrl.origin);
  const value = verifyToken("cart", decodeURIComponent(token));
  if (!value) return NextResponse.redirect(home, 302);
  const [checkoutId, reminder] = value.split(":");
  const { data: row } = await supabaseService.from("abandoned_checkouts").select("id, recovery_url, status").eq("id", checkoutId).maybeSingle();
  if (!row?.recovery_url || !/^https:\/\//.test(row.recovery_url)) return NextResponse.redirect(home, 302);
  const now = new Date().toISOString();
  await supabaseService.from("abandoned_checkouts").update({ last_clicked_at: now }).eq("id", row.id);
  // Count the click on the reminder e-mail itself (independent of Resend's click tracking).
  const { data: job } = await supabaseService.from("email_jobs").select("message_id").eq("idempotency_key", `abandoned_cart_${reminder === "2" ? 2 : 1}:${row.id}`).maybeSingle();
  if (job?.message_id) {
    const { data: msg } = await supabaseService.from("email_messages").select("click_count, clicked_at").eq("id", job.message_id).maybeSingle();
    if (msg) await supabaseService.from("email_messages").update({ click_count: (msg.click_count ?? 0) + 1, clicked_at: msg.clicked_at ?? now }).eq("id", job.message_id);
  }
  if (row.status === "recovered") return NextResponse.redirect(home, 302);
  return NextResponse.redirect(row.recovery_url, 302);
}
