import { deliverEmail, type DeliveryMeta } from "@/lib/email/system/deliver";
import { getEmailSettings } from "@/lib/email/system/settings";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { supabaseService } from "@/lib/supabase/service-client";

if (typeof window !== "undefined") {
  throw new Error("lib/email/send.ts must never be imported into client code");
}

export type SendEmailResult = { ok: true; id: string | null; held?: boolean } | { ok: false; error: string };

export type SendEmailOptions = {
  // Optional: Resend sends one email per key (within 24 hours) however many times it is retried.
  idempotencyKey?: string;
  /**
   * Who/what is sending. With an automationKey the e-mail honours that automation's on/off switch
   * and the global pause (a paused e-mail is held in the queue and sent when the pause is lifted).
   * Without one it is treated as a manual/system e-mail and always sent.
   */
  meta?: Partial<DeliveryMeta>;
};

/**
 * Sends one email through the e-mail system (lib/email/system/deliver.ts): logged in
 * email_messages, Reply-To support@ by default, suppressions respected. Never throws: callers record
 * an email as sent only when `ok` is true, and every failure is written to integration_errors
 * (source "email") so it is visible without Vercel log access.
 */
export async function sendEmail(
  params: { to: string; subject: string; html: string; replyTo?: string; text?: string },
  options: SendEmailOptions = {}
): Promise<SendEmailResult> {
  const meta: DeliveryMeta = { sentBy: options.meta?.automationKey ? "automation" : "system", ...options.meta };
  if (meta.automationKey && !meta.isTest && meta.sentBy !== "manual") {
    const state = await getAutomationState(meta.automationKey);
    if (state && !state.enabled) return { ok: false, error: `automation_disabled: Automationen "${state.def.name}" är avstängd i E-post → Automatiseringar` };
    const settings = await getEmailSettings();
    if (settings.automationsPaused) {
      // Held, not dropped: the worker sends it once the global pause is lifted.
      const key = options.idempotencyKey ?? `held/${meta.automationKey}/${params.to}/${params.subject}`;
      const { error } = await supabaseService.from("email_jobs").upsert(
        {
          automation_key: meta.automationKey,
          idempotency_key: `raw:${key}`.slice(0, 300),
          to_email: params.to,
          order_id: meta.orderId ?? null,
          payload: { raw: true, subject: params.subject, html: params.html, text: params.text ?? null, replyTo: params.replyTo ?? null, providerIdempotencyKey: options.idempotencyKey ?? null, meta },
        },
        { onConflict: "idempotency_key", ignoreDuplicates: true }
      );
      if (error) return { ok: false, error: `Kunde inte lägga mejlet i kön: ${error.message}` };
      return { ok: true, id: null, held: true };
    }
  }
  const result = await deliverEmail({
    to: params.to,
    subject: params.subject,
    html: params.html,
    text: params.text,
    replyTo: params.replyTo,
    idempotencyKey: options.idempotencyKey,
    meta,
  });
  if (result.ok) return { ok: true, id: result.providerId };
  return { ok: false, error: result.error };
}
