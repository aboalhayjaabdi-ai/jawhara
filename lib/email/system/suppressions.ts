import { supabaseService } from "@/lib/supabase/service-client";
import { normalizeEmail } from "./format";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/suppressions.ts must never be imported into client code");
}

export type SuppressionScope = "marketing" | "all";

export async function getSuppression(email: string): Promise<{ scope: SuppressionScope; reason: string } | null> {
  const { data } = await supabaseService.from("email_suppressions").select("scope, reason").eq("email", normalizeEmail(email)).maybeSingle();
  return (data as any) ?? null;
}

/** Whether an e-mail may go to this address. Marketing respects both scopes; transactional only "all". */
export async function isBlocked(email: string, marketing: boolean): Promise<string | null> {
  const s = await getSuppression(email);
  if (!s) return null;
  if (s.scope === "all") return `Adressen är spärrad (${s.reason})`;
  if (marketing) return "Kunden har avregistrerat sig från marknadsföring";
  return null;
}

/**
 * Records an unsubscribe/bounce/complaint. Takes effect immediately for every queued e-mail (the
 * worker re-checks before each send). A marketing unsubscribe also clears the customer's
 * accepts_marketing flag so the rest of the shop sees it.
 */
export async function suppress(email: string, scope: SuppressionScope, reason: string, source: string): Promise<void> {
  const e = normalizeEmail(email);
  const existing = await getSuppression(e);
  // Never downgrade "all" to "marketing".
  if (existing?.scope === "all" && scope === "marketing") return;
  await supabaseService.from("email_suppressions").upsert({ email: e, scope, reason, source, created_at: new Date().toISOString() }, { onConflict: "email" });
  if (scope === "marketing" || scope === "all") {
    await supabaseService
      .from("customers")
      .update({ accepts_marketing: false, marketing_consent_updated_at: new Date().toISOString() })
      .ilike("email", e)
      .eq("accepts_marketing", true);
  }
  // Stop marketing jobs already in the queue for this address.
  await supabaseService
    .from("email_jobs")
    .update({ status: "cancelled", skip_reason: "Avregistrerad", updated_at: new Date().toISOString() })
    .ilike("to_email", e)
    .eq("status", "pending")
    .in("automation_key", ["abandoned_cart_1", "abandoned_cart_2", "recommendations", "next_purchase_discount", "winback", "welcome", "campaign"]);
  await supabaseService
    .from("abandoned_checkouts")
    .update({ status: "stopped", stop_reason: "Avregistrerad", updated_at: new Date().toISOString() })
    .ilike("email", e)
    .in("status", ["tracking", "scheduled", "reminded_1"]);
}

export async function unsuppress(email: string): Promise<void> {
  await supabaseService.from("email_suppressions").delete().eq("email", normalizeEmail(email));
}

/** Marketing consent as recorded on the customer (Shopify accepts_marketing). */
export async function hasMarketingConsent(email: string): Promise<boolean> {
  const { data } = await supabaseService.from("customers").select("accepts_marketing").ilike("email", normalizeEmail(email)).eq("accepts_marketing", true).limit(1);
  return (data ?? []).length > 0;
}
