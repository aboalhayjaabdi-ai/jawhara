import Anthropic from "@anthropic-ai/sdk";
import { supabaseService } from "@/lib/supabase/service-client";
import { getEmailSettings, type AiSettings } from "@/lib/email/system/settings";
import { notify } from "@/lib/email/system/notifications";
import { stockholmDateKey, stockholmDayStart } from "@/lib/email/system/format";
import { costOf } from "./cost";

if (typeof window !== "undefined") {
  throw new Error("lib/email/ai/client.ts must never be imported into client code");
}

let client: Anthropic | null = null;
function getClient(): Anthropic | null {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!client) client = new Anthropic({ maxRetries: 2, timeout: 90_000 });
  return client;
}

export function aiConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY;
}

export async function aiSpend(): Promise<{ today: number; month: number }> {
  const todayKey = stockholmDateKey(new Date());
  const dayStart = stockholmDayStart(todayKey).toISOString();
  const monthStart = stockholmDayStart(`${todayKey.slice(0, 7)}-01`).toISOString();
  const { data } = await supabaseService.from("ai_usage_log").select("cost_usd, created_at").gte("created_at", monthStart).limit(20000);
  let today = 0;
  let month = 0;
  for (const r of data ?? []) {
    const c = Number(r.cost_usd ?? 0);
    month += c;
    if (r.created_at >= dayStart) today += c;
  }
  return { today, month };
}

export type AiBlock = { ok: false; reason: "not_configured" | "disabled" | "paused" | "budget_day" | "budget_month" };

/** Whether an AI call may be made now (key present, AI on, not paused, within budget). */
export async function aiAvailable(ai?: AiSettings): Promise<{ ok: true } | AiBlock> {
  if (!aiConfigured()) return { ok: false, reason: "not_configured" };
  const settings = ai ?? (await getEmailSettings()).ai;
  if (!settings.enabled) return { ok: false, reason: "disabled" };
  if (settings.paused) return { ok: false, reason: "paused" };
  const spend = await aiSpend();
  if (settings.dailyBudgetUsd > 0 && spend.today >= settings.dailyBudgetUsd) {
    await notify({ kind: "ai_budget", title: "AI-kostnadsgränsen för idag är nådd", body: `Förbrukat $${spend.today.toFixed(2)} av $${settings.dailyBudgetUsd}. AI-utkast skapas inte förrän i morgon.`, link: "/admin/email/installningar", dedupeKey: `ai_budget_day:${stockholmDateKey(new Date())}` });
    return { ok: false, reason: "budget_day" };
  }
  if (settings.monthlyBudgetUsd > 0 && spend.month >= settings.monthlyBudgetUsd) {
    await notify({ kind: "ai_budget", title: "AI-kostnadsgränsen för månaden är nådd", body: `Förbrukat $${spend.month.toFixed(2)} av $${settings.monthlyBudgetUsd}.`, link: "/admin/email/installningar", dedupeKey: `ai_budget_month:${stockholmDateKey(new Date()).slice(0, 7)}` });
    return { ok: false, reason: "budget_month" };
  }
  return { ok: true };
}

export const AI_BLOCK_TEXT: Record<AiBlock["reason"], string> = {
  not_configured: "AI är inte konfigurerad (ANTHROPIC_API_KEY saknas).",
  disabled: "AI-kundservice är avstängd i inställningarna.",
  paused: "AI är pausad.",
  budget_day: "Dagens kostnadsgräns för AI är nådd.",
  budget_month: "Månadens kostnadsgräns för AI är nådd.",
};

/**
 * One structured-output call. The system prompt is split into a stable, cached part (instructions
 * + knowledge) and nothing else; per-conversation data goes in the user turn. Usage and cost are
 * always logged, also for failed calls.
 */
export async function callStructured<T>(input: {
  model: string;
  purpose: string;
  conversationId: string | null;
  system: Array<{ text: string; cache?: boolean }>;
  user: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
  estimatedCostUsd: number;
}): Promise<{ ok: true; data: T; costUsd: number } | { ok: false; error: string; costUsd: number }> {
  const c = getClient();
  if (!c) return { ok: false, error: "ANTHROPIC_API_KEY saknas", costUsd: 0 };
  const log = async (usage: any, ok: boolean, error: string | null) => {
    const cost = usage ? costOf(input.model, usage) : 0;
    await supabaseService.from("ai_usage_log").insert({
      purpose: input.purpose,
      model: input.model,
      input_tokens: usage?.input_tokens ?? 0,
      output_tokens: usage?.output_tokens ?? 0,
      cache_read_tokens: usage?.cache_read_input_tokens ?? 0,
      cache_write_tokens: usage?.cache_creation_input_tokens ?? 0,
      cost_usd: cost,
      estimated_cost_usd: input.estimatedCostUsd,
      conversation_id: input.conversationId,
      ok,
      error: error?.slice(0, 500) ?? null,
    });
    return cost;
  };
  try {
    const res = await c.messages.create({
      model: input.model,
      max_tokens: input.maxTokens ?? 8000,
      system: input.system.map((b) => ({ type: "text" as const, text: b.text, ...(b.cache ? { cache_control: { type: "ephemeral" as const } } : {}) })),
      messages: [{ role: "user", content: input.user }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: input.schema } },
    });
    if (res.stop_reason === "refusal") {
      const cost = await log(res.usage, false, "refusal");
      return { ok: false, error: "AI:n avböjde att svara på det här meddelandet", costUsd: cost };
    }
    if (res.stop_reason === "max_tokens") {
      const cost = await log(res.usage, false, "max_tokens");
      return { ok: false, error: "AI-svaret blev för långt och avbröts", costUsd: cost };
    }
    const text = res.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
    let data: T;
    try {
      data = JSON.parse(text) as T;
    } catch {
      const cost = await log(res.usage, false, "invalid json");
      return { ok: false, error: "AI-svaret kunde inte tolkas", costUsd: cost };
    }
    const cost = await log(res.usage, true, null);
    return { ok: true, data, costUsd: cost };
  } catch (err) {
    const message = err instanceof Anthropic.APIError ? `${err.status ?? ""} ${err.message}`.trim() : (err as Error)?.message ?? String(err);
    await log(null, false, message);
    return { ok: false, error: message, costUsd: 0 };
  }
}
