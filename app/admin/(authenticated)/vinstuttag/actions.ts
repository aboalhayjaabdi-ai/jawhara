"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireFullAdmin, logAdminAction } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { stockholmDate } from "@/lib/stockholm-time";

export type CashActionResult = { ok: true } | { ok: false; error: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "48 000", "48000,50" or "-1 200" → number; null when it is not a sensible amount. */
function parseAmount(v: unknown, { allowNegative = false, max = 100_000_000 } = {}): number | null {
  const text = String(v ?? "")
    .replace(/[\s\u00a0]/g, "")
    .replace(/kr$/i, "")
    .replace(",", ".");
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || Math.abs(n) > max || (!allowNegative && n < 0)) return null;
  return Math.round(n * 100) / 100;
}

function validDate(v: unknown, today: string): string | null {
  if (typeof v !== "string" || !DATE_RE.test(v)) return null;
  if (Number.isNaN(Date.parse(`${v}T12:00:00Z`)) || v > today || v < "2024-01-01") return null;
  return v;
}

async function save(rows: { key: string; value: unknown }[], adminId: string): Promise<CashActionResult> {
  const now = new Date().toISOString();
  const { error } = await supabaseService.from("cash_plan_settings").upsert(
    rows.map((r) => ({ key: r.key, value: r.value, updated_at: now, updated_by: adminId })),
    { onConflict: "key" },
  );
  if (error) return { ok: false, error: "Kunde inte spara. Försök igen." };
  revalidatePath("/admin/vinstuttag");
  return { ok: true };
}

/** Today's balance on the business account. Only the owner's full admin accounts may do this. */
export async function saveBalance(input: { balance: string }): Promise<CashActionResult> {
  const admin = await requireAdmin();
  const denied = requireFullAdmin(admin);
  if (denied) return denied;
  const sek = parseAmount(input.balance, { allowNegative: true });
  if (sek === null) return { ok: false, error: "Skriv saldot i kronor, t.ex. 48 000." };
  const r = await save([{ key: "balance", value: { sek, date: stockholmDate() } }], admin.adminId);
  // The amount itself stays out of the audit log.
  if (r.ok) await logAdminAction(admin.adminId, "cash_plan.balance_updated", "cash_plan_settings", "balance");
  return r;
}

export async function saveCashSettings(input: { purchasedThrough: string; freightPaidThrough: string; bufferSek: string; payoutBusinessDays: string; invoiceDaysAfterShipping: string }): Promise<CashActionResult> {
  const admin = await requireAdmin();
  const denied = requireFullAdmin(admin);
  if (denied) return denied;
  const today = stockholmDate();

  const purchasedThrough = validDate(input.purchasedThrough, today);
  if (!purchasedThrough) return { ok: false, error: "Ange ett giltigt datum för inköpen (inte i framtiden)." };
  const freightPaidThrough = validDate(input.freightPaidThrough, today);
  if (!freightPaidThrough) return { ok: false, error: "Ange ett giltigt datum för senaste betalda fraktfakturan (inte i framtiden)." };
  const bufferSek = parseAmount(input.bufferSek, { max: 10_000_000 });
  if (bufferSek === null) return { ok: false, error: "Ange bufferten i kronor (0 eller mer)." };
  const days = Number(input.payoutBusinessDays);
  if (!Number.isInteger(days) || days < 1 || days > 30) return { ok: false, error: "Ange antal vardagar till utbetalning, 1–30." };
  const invoiceDays = Number(input.invoiceDaysAfterShipping);
  if (!Number.isInteger(invoiceDays) || invoiceDays < 0 || invoiceDays > 60) return { ok: false, error: "Ange hur många dagar efter skick fraktfakturan kommer, 0–60." };

  const r = await save(
    [
      { key: "purchased_through", value: purchasedThrough },
      { key: "freight_paid_through", value: freightPaidThrough },
      { key: "buffer_sek", value: bufferSek },
      { key: "payout_business_days", value: days },
      { key: "invoice_days_after_shipping", value: invoiceDays },
    ],
    admin.adminId,
  );
  if (r.ok) await logAdminAction(admin.adminId, "cash_plan.settings_updated", "cash_plan_settings", "settings", { purchasedThrough, freightPaidThrough, bufferSek, payoutBusinessDays: days, invoiceDaysAfterShipping: invoiceDays });
  return r;
}
