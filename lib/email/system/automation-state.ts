import { supabaseService } from "@/lib/supabase/service-client";
import { AUTOMATIONS, getAutomation, type AutomationDef } from "./registry";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/automation-state.ts must never be imported into client code");
}

export type AutomationState = {
  def: AutomationDef;
  enabled: boolean;
  delayMinutes: number | null;
  config: Record<string, unknown>;
  overridden: boolean;
  /** The admin has set a fixed delay (otherwise the default, or the statistics for statsDriven). */
  customDelay: boolean;
  updatedAt: string | null;
};

let cache: { at: number; rows: Map<string, any> } | null = null;

async function overrides(fresh = false): Promise<Map<string, any>> {
  if (!fresh && cache && Date.now() - cache.at < 10_000) return cache.rows;
  const { data, error } = await supabaseService.from("email_automation_settings").select("*");
  if (error) console.error("email_automation_settings read failed", error.message);
  const rows = new Map((data ?? []).map((r: any) => [r.key, r]));
  cache = { at: Date.now(), rows };
  return rows;
}

function toState(def: AutomationDef, row: any | undefined): AutomationState {
  return {
    def,
    enabled: row ? !!row.enabled : def.defaultEnabled,
    delayMinutes: row && row.delay_minutes !== null && row.delay_minutes !== undefined && def.delayEditable ? Number(row.delay_minutes) : def.defaultDelayMinutes,
    config: (row?.config as Record<string, unknown>) ?? {},
    overridden: !!row,
    customDelay: !!(row && row.delay_minutes !== null && row.delay_minutes !== undefined && def.delayEditable),
    updatedAt: row?.updated_at ?? null,
  };
}

export async function getAutomationState(key: string, opts: { fresh?: boolean } = {}): Promise<AutomationState | null> {
  const def = getAutomation(key);
  if (!def) return null;
  return toState(def, (await overrides(opts.fresh)).get(key));
}

export async function listAutomationStates(): Promise<AutomationState[]> {
  const rows = await overrides(true);
  return AUTOMATIONS.map((def) => toState(def, rows.get(def.key)));
}

export async function setAutomationState(
  key: string,
  patch: { enabled?: boolean; delayMinutes?: number | null; config?: Record<string, unknown> },
  adminId: string
): Promise<void> {
  const current = await getAutomationState(key, { fresh: true });
  if (!current) throw new Error("Okänd automation");
  const delay = patch.delayMinutes !== undefined ? patch.delayMinutes : current.delayMinutes;
  if (delay !== null && delay !== undefined && (!Number.isFinite(delay) || delay < 0 || delay > 365 * 24 * 60)) throw new Error("Ogiltig fördröjning");
  const { error } = await supabaseService.from("email_automation_settings").upsert(
    {
      key,
      enabled: patch.enabled ?? current.enabled,
      delay_minutes: current.def.delayEditable ? delay : null,
      config: { ...current.config, ...(patch.config ?? {}) },
      updated_at: new Date().toISOString(),
      updated_by: adminId,
    },
    { onConflict: "key" }
  );
  cache = null;
  if (error) throw new Error(error.message);
}

export function invalidateAutomationStates() {
  cache = null;
}
