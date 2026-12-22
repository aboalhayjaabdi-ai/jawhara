"use server";

import { revalidatePath } from "next/cache";
import { requireFullAdminSession, requireRole, logAdminAction } from "@/lib/admin/auth";
import { callBetalkontroll } from "@/lib/betalkontroll/client";

export type KlarnaActionResult = { ok: true; message: string } | { ok: false; error: string };

const PATH = "/admin/klarna-kontroll";
const fail = (e: unknown): KlarnaActionResult => ({ ok: false, error: e instanceof Error ? e.message : "Något gick fel." });

export async function decideReview(id: string, decision: "approve" | "reject"): Promise<KlarnaActionResult> {
  const admin = await requireFullAdminSession();
  if (!/^\d{1,20}$/.test(id) || !["approve", "reject"].includes(decision)) return { ok: false, error: "Ogiltig begäran." };
  try {
    // Loggas före anropet: beslutet kan ha gått igenom även om svaret uteblir.
    await logAdminAction(admin.adminId, `klarna_control.${decision}`, "klarna_review", id);
    const r = await callBetalkontroll<{ ok: boolean }>({ action: "decide", id, decision }, 55_000);
    revalidatePath(PATH, "layout");
    return r.ok ? { ok: true, message: decision === "approve" ? "Ordern är godkänd." : "Ordern är nekad och avbryts." } : { ok: false, error: "Ordern väntar inte längre på beslut. Ladda om sidan." };
  } catch (e) { return fail(e); }
}

export async function retryReview(id: string): Promise<KlarnaActionResult> {
  await requireFullAdminSession();
  if (!/^\d{1,20}$/.test(id)) return { ok: false, error: "Ogiltig begäran." };
  try { await callBetalkontroll({ action: "retry", id }, 55_000); revalidatePath(PATH, "layout"); return { ok: true, message: "Nytt försök är gjort." }; } catch (e) { return fail(e); }
}

export async function setAutomation(on: boolean, confirmed: boolean): Promise<KlarnaActionResult> {
  const admin = await requireFullAdminSession();
  const role = requireRole(admin, "admin");
  if (!role.ok) return role;
  try {
    const r = await callBetalkontroll<{ ok: boolean; error?: string }>({ action: "mode", mode: on === true ? "live" : "test", confirmed: confirmed === true }, 30_000);
    if (!r.ok) return { ok: false, error: r.error ?? "Läget kunde inte ändras." };
    await logAdminAction(admin.adminId, on ? "klarna_control.enable" : "klarna_control.disable", "klarna_review");
    revalidatePath(PATH, "layout");
    return { ok: true, message: on ? "Automatiken är på." : "Automatiken är av." };
  } catch (e) { return fail(e); }
}

export async function sendKlarnaTestMail(): Promise<KlarnaActionResult> {
  await requireFullAdminSession();
  try { const r = await callBetalkontroll<{ ok: boolean; error?: string }>({ action: "testmail" }); return r.ok ? { ok: true, message: "Testmejlet är skickat." } : { ok: false, error: r.error ?? "Mejlet skickades inte." }; } catch (e) { return fail(e); }
}
