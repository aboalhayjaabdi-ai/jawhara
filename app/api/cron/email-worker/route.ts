import { NextRequest, NextResponse } from "next/server";
import { processDueJobs } from "@/lib/email/system/worker";
import { scheduleTimeBased } from "@/lib/email/automations/scheduler";
import { syncAbandonedCheckouts } from "@/lib/email/automations/abandoned-sync";
import { pollShipments } from "@/lib/email/automations/tracking-poll";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { getEmailSettings } from "@/lib/email/system/settings";
import { logIntegrationError } from "@/lib/monitoring/log-integration-error";
import { refreshDeliveryStatsDaily } from "@/lib/email/system/delivery-stats";

export const maxDuration = 60;

/**
 * Every 5 minutes (Supabase pg_cron "email-worker-5min", same secret as the order sync): queues
 * time-based e-mails, syncs abandoned checkouts, re-reads carrier status for shipments in transit,
 * and sends whatever is due. Each step is idempotent and time-boxed, so overlapping or repeated
 * calls are harmless. Nothing reaches a customer while E-post → Inställningar → Testläge is on
 * (except the e-mails that were already live before the e-mail system).
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const matches = (secret: string | undefined) => !!secret && authHeader === `Bearer ${secret}`;
  if (![process.env.CRON_SECRET, process.env.EXTERNAL_CRON_SECRET, process.env.SUPABASE_CRON_SECRET].some(matches)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn();
    } catch (err) {
      const message = (err as Error)?.message ?? String(err);
      out[name] = { error: message };
      await logIntegrationError("email", `email-worker ${name}: ${message}`);
    }
  };
  const settings = await getEmailSettings({ fresh: true });
  // Delivery statistics over all orders, once a day: they set when the delivery e-mails go out.
  await step("deliveryStats", refreshDeliveryStatsDaily);
  if (!settings.automationsPaused) {
    await step("schedule", scheduleTimeBased);
    const cart = await getAutomationState("abandoned_cart_1");
    if (cart?.enabled) await step("abandonedCheckouts", () => syncAbandonedCheckouts());
    await step("tracking", () => pollShipments({ budgetMs: 20_000 }));
  }
  await step("send", () => processDueJobs({ budgetMs: Math.max(10_000, 50_000 - (Date.now() - started)) }));
  return NextResponse.json({ ms: Date.now() - started, ...out });
}
