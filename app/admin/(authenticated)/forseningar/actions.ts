"use server";

import { revalidatePath } from "next/cache";
import { requireFullAdminSession, logAdminAction } from "@/lib/admin/auth";
import { sendDelayNotice } from "@/lib/email/delay-notice";

/** "Skicka förseningsmejl" for one order (after it has been checked on 17TRACK). */
export async function sendDelayNoticeAction(orderId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = await requireFullAdminSession();
  const result = await sendDelayNotice(orderId, admin.adminId);
  await logAdminAction(admin.adminId, "orders.delay_notice", "order", orderId, result.ok ? { sent: true } : { sent: false, error: result.error });
  revalidatePath("/admin/forseningar");
  return result.ok ? { ok: true } : { ok: false, error: result.error ?? "Mejlet kunde inte skickas" };
}
