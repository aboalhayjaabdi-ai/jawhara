import { supabaseService } from "@/lib/supabase/service-client";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/settings.ts must never be imported into client code");
}

// ------------------------------------------------------------------ AI

export type AiMode = "auto" | "approval" | "manual";

// The category list lives in a plain module so admin client components can use it too.
import { AI_CATEGORIES, type AiCategory } from "./ai-categories";
export { AI_CATEGORIES, type AiCategory };

/** Situations that always need a human before anything is sent (unless the admin turns a rule off). */
export const APPROVAL_RULES = [
  ["refund", "Återbetalningar"],
  ["return_decision", "Returbeslut"],
  ["complaint", "Reklamationer"],
  ["compensation", "Kompensation eller ersättning"],
  ["discount", "Rabatter och rabattkoder"],
  ["order_change", "Ändring av order eller adress"],
  ["cancellation", "Avbokning"],
  ["payment_dispute", "Betalningstvist, chargeback, Klarna-ärende"],
  ["legal", "Juridiska frågor, hot om anmälan"],
  ["serious_complaint", "Allvarliga klagomål"],
  ["lost_parcel", "Försvunnet paket"],
  ["very_unhappy", "Mycket missnöjd kund"],
  ["insufficient_info", "Otillräcklig information"],
  ["unverified_identity", "Overifierad identitet"],
  ["low_confidence", "Låg säkerhet i AI-svaret"],
  ["first_contact", "Kundens första kontakt (alltid granska)"],
] as const;
export type ApprovalRule = (typeof APPROVAL_RULES)[number][0];

export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (bäst kvalitet)", inputPerMTok: 4, outputPerMTok: 20, cacheReadPerMTok: 0.2, cacheWritePerMTok: 5 },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (balanserad)", inputPerMTok: 2, outputPerMTok: 10, cacheReadPerMTok: 0.1, cacheWritePerMTok: 2.5 },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (billigast)", inputPerMTok: 0.1, outputPerMTok: 0.5, cacheReadPerMTok: 0.01, cacheWritePerMTok: 0.125 },
] as const;

export type AiSettings = {
  enabled: boolean;
  paused: boolean;
  mode: AiMode;
  categoryModes: Partial<Record<AiCategory, AiMode>>;
  model: string;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  approvalRules: Record<ApprovalRule, boolean>;
  minConfidenceForAuto: number;
  maxAutoRepliesPerThread: number;
  /** Draft replies automatically when a customer e-mail arrives (otherwise only on request). */
  draftOnInbound: boolean;
  /**
   * Claude (owner's Claude Pro, scheduled task + Gmail): rules that make Claude leave a Gmail draft
   * for the owner instead of sending. All off by default: Claude answers and tells the owner what to do.
   */
  holdRules: Record<ApprovalRule, boolean>;
  /** The Gmail address Claude reads and answers from (identifies our own messages in a thread). */
  gmailAddress: string;
  /** Customers Claude never answers: the owner handles them by hand. */
  noReplyCustomers: string[];
  /** Replies Claude may send to one customer within 14 days; after that the owner takes over. */
  maxAutoRepliesPerCustomer: number;
  /** The schedule the owner set for the Claude task, as the owner wrote it (shown in admin, never guessed). */
  scheduleNote: string;
};

// ------------------------------------------------------------------ notifications

export const NOTIFICATION_KINDS = [
  ["new_message", "Nytt kundmejl", "normal"],
  ["awaiting_approval", "AI-svar väntar på godkännande", "high"],
  ["send_failed", "Mejl kunde inte skickas", "high"],
  ["bounce", "Studsande mejl eller spamklagomål", "high"],
  ["tracking_stalled", "Spårning har inte uppdaterats", "normal"],
  ["delivery_failed", "Misslyckad leverans", "high"],
  ["returned_to_sender", "Paket på väg tillbaka till avsändaren", "urgent"],
  ["pickup_waiting", "Paket väntar på uthämtning", "low"],
  ["return_requested", "Ny returförfrågan", "normal"],
  ["complaint", "Ny reklamation", "high"],
  ["payment_dispute", "Betalningstvist eller juridiskt ärende", "urgent"],
  ["unhappy_customer", "Mycket missnöjd kund", "high"],
  ["ai_budget", "AI-kostnadsgräns nådd", "high"],
  ["owner_action", "Kundärende kräver din åtgärd", "high"],
  ["claude_problem", "Problem med Claude-kundservicen", "high"],
  ["cart_recovered", "Övergiven varukorg återvunnen", "low"],
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number][0];

// ------------------------------------------------------------------ delivery

export type DeliverySettings = {
  pickupReminderDays: number;
  stalledTrackingDays: number;
  stalledCustomerEmail: boolean;
  /** How often a shipment's carrier status is re-checked (hours). */
  pollIntervalHours: number;
  /** Stop polling a shipment this many days after it shipped. */
  pollMaxDays: number;
};

// ------------------------------------------------------------------ abandoned cart

export type AbandonedCartSettings = {
  firstDelayMinutes: number;
  secondDelayMinutes: number;
  /** Only e-mail customers with a recorded marketing consent (Shopify SUBSCRIBED). */
  requireConsent: boolean;
  discountEnabled: boolean;
  discountCode: string;
  discountText: string;
  /** No cart reminder if the customer got another marketing/automation e-mail within this window. */
  crossFlowCooldownHours: number;
  /** A purchase within this many days of a reminder click counts as recovered by it. */
  attributionDays: number;
  minValue: number;
  /** Admin confirms Shopify's own abandoned-checkout e-mails are turned off (prevents doubles). */
  shopifyEmailsDisabled: boolean;
};

export type InboundSettings = {
  /** Reply-To support+<ref>@ so replies thread reliably (needs plus addressing on the mailbox). */
  plusAddressing: boolean;
  /** Ignore e-mails from these addresses/domains (newsletters, carriers' noreply). */
  ignoreSenders: string[];
};

export type EmailSettings = {
  senderName: string;
  senderAddress: string;
  replyTo: string;
  marketingSenderAddress: string;
  testMode: boolean;
  divertToTest: boolean;
  testRecipients: string[];
  automationsPaused: boolean;
  marketingEnabled: boolean;
  ai: AiSettings;
  notifications: Record<NotificationKind, boolean>;
  delivery: DeliverySettings;
  abandonedCart: AbandonedCartSettings;
  inbound: InboundSettings;
  updatedAt: string | null;
};

export const DEFAULT_AI: AiSettings = {
  enabled: true,
  paused: false,
  // Helautomatiskt är standard (ägarens val). Testläget gäller ändå: utanför testadresserna blir
  // svaren Gmail-utkast tills ägaren stänger av testläget.
  mode: "auto",
  categoryModes: {},
  model: "claude-opus-5-5",
  dailyBudgetUsd: 5,
  monthlyBudgetUsd: 60,
  approvalRules: Object.fromEntries(APPROVAL_RULES.map(([k]) => [k, true])) as Record<ApprovalRule, boolean>,
  minConfidenceForAuto: 0.85,
  maxAutoRepliesPerThread: 8,
  draftOnInbound: true,
  holdRules: Object.fromEntries(APPROVAL_RULES.map(([k]) => [k, false])) as Record<ApprovalRule, boolean>,
  gmailAddress: "",
  noReplyCustomers: [],
  maxAutoRepliesPerCustomer: 5,
  scheduleNote: "Varje timme",
};

export const DEFAULT_DELIVERY: DeliverySettings = { pickupReminderDays: 3, stalledTrackingDays: 7, stalledCustomerEmail: true, pollIntervalHours: 6, pollMaxDays: 60 };

export const DEFAULT_ABANDONED: AbandonedCartSettings = {
  firstDelayMinutes: 60,
  secondDelayMinutes: 24 * 60,
  requireConsent: true,
  discountEnabled: false,
  discountCode: "",
  discountText: "",
  crossFlowCooldownHours: 48,
  attributionDays: 7,
  minValue: 0,
  shopifyEmailsDisabled: false,
};

export const DEFAULT_INBOUND: InboundSettings = { plusAddressing: false, ignoreSenders: ["mailer-daemon", "noreply@shopify.com", "no-reply@", "noreply@"] };

const DEFAULT_NOTIFICATIONS = Object.fromEntries(NOTIFICATION_KINDS.map(([k]) => [k, true])) as Record<NotificationKind, boolean>;

function num(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function merge<T extends Record<string, unknown>>(defaults: T, raw: unknown): T {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { ...defaults };
  for (const [k, def] of Object.entries(defaults)) {
    if (!(k in src)) continue;
    const v = src[k];
    if (typeof def === "boolean") out[k] = typeof v === "boolean" ? v : def;
    else if (typeof def === "number") out[k] = num(v, def);
    else if (typeof def === "string") out[k] = typeof v === "string" ? v : def;
    else if (Array.isArray(def)) out[k] = Array.isArray(v) ? v.filter((x) => typeof x === "string") : def;
    else if (def && typeof def === "object") out[k] = { ...(def as object), ...(v && typeof v === "object" ? (v as object) : {}) };
  }
  return out as T;
}

export function parseEmailSettings(row: Record<string, any> | null): EmailSettings {
  const r = row ?? {};
  const ai = merge(DEFAULT_AI as unknown as Record<string, unknown>, r.ai) as unknown as AiSettings;
  ai.approvalRules = { ...DEFAULT_AI.approvalRules, ...(r.ai?.approvalRules ?? {}) };
  ai.holdRules = { ...DEFAULT_AI.holdRules, ...(r.ai?.holdRules ?? {}) };
  ai.gmailAddress = String(ai.gmailAddress ?? "").trim().toLowerCase();
  ai.maxAutoRepliesPerThread = Math.round(num(ai.maxAutoRepliesPerThread, DEFAULT_AI.maxAutoRepliesPerThread, 0, 50));
  ai.noReplyCustomers = (Array.isArray(ai.noReplyCustomers) ? ai.noReplyCustomers : []).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  ai.maxAutoRepliesPerCustomer = Math.round(num(ai.maxAutoRepliesPerCustomer, DEFAULT_AI.maxAutoRepliesPerCustomer, 0, 50));
  ai.minConfidenceForAuto = num(ai.minConfidenceForAuto, 0.85, 0, 1);
  if (!AI_MODELS.some((m) => m.id === ai.model)) ai.model = DEFAULT_AI.model;
  if (!["auto", "approval", "manual"].includes(ai.mode)) ai.mode = DEFAULT_AI.mode;
  return {
    senderName: r.sender_name ?? "Jawhara",
    senderAddress: r.sender_address ?? "bestallning@jawhara.se",
    replyTo: r.reply_to ?? "support@jawhara.se",
    marketingSenderAddress: r.marketing_sender_address ?? "nyheter@jawhara.se",
    testMode: r.test_mode ?? true,
    divertToTest: r.divert_to_test ?? false,
    testRecipients: (r.test_recipients ?? ["support@jawhara.se"]).filter(Boolean),
    automationsPaused: r.automations_paused ?? false,
    marketingEnabled: r.marketing_enabled ?? false,
    ai,
    notifications: { ...DEFAULT_NOTIFICATIONS, ...(r.notifications ?? {}) },
    delivery: merge(DEFAULT_DELIVERY as unknown as Record<string, unknown>, r.delivery) as unknown as DeliverySettings,
    abandonedCart: merge(DEFAULT_ABANDONED as unknown as Record<string, unknown>, r.abandoned_cart) as unknown as AbandonedCartSettings,
    inbound: merge(DEFAULT_INBOUND as unknown as Record<string, unknown>, r.inbound) as unknown as InboundSettings,
    updatedAt: r.updated_at ?? null,
  };
}

let cached: { at: number; value: EmailSettings } | null = null;

/** Settings are read fresh at most every 10 seconds per server instance (and always right after a save). */
export async function getEmailSettings(opts: { fresh?: boolean } = {}): Promise<EmailSettings> {
  if (!opts.fresh && cached && Date.now() - cached.at < 10_000) return cached.value;
  const { data, error } = await supabaseService.from("email_settings").select("*").eq("id", 1).maybeSingle();
  if (error) console.error("email_settings read failed", error.message);
  const value = parseEmailSettings(data);
  cached = { at: Date.now(), value };
  return value;
}

export function invalidateEmailSettings() {
  cached = null;
}

export type EmailSettingsPatch = Partial<{
  sender_name: string;
  sender_address: string;
  reply_to: string;
  marketing_sender_address: string;
  test_mode: boolean;
  divert_to_test: boolean;
  test_recipients: string[];
  automations_paused: boolean;
  marketing_enabled: boolean;
  ai: AiSettings;
  notifications: Record<string, boolean>;
  delivery: DeliverySettings;
  abandoned_cart: AbandonedCartSettings;
  inbound: InboundSettings;
}>;

export async function updateEmailSettings(patch: EmailSettingsPatch, adminId: string | null): Promise<void> {
  const { error } = await supabaseService
    .from("email_settings")
    .update({ ...patch, updated_at: new Date().toISOString(), updated_by: adminId })
    .eq("id", 1);
  invalidateEmailSettings();
  if (error) throw new Error(error.message);
}

/** The From header for an e-mail kind. Marketing goes from its own address to keep reputations apart. */
export function fromHeader(settings: EmailSettings, kind: "transactional" | "marketing" | "support" = "transactional"): string {
  const name = settings.senderName.replace(/["<>]/g, "").trim() || "Jawhara";
  if (kind === "marketing") return `${name} <${settings.marketingSenderAddress}>`;
  if (kind === "support") return `${name} <${settings.replyTo}>`;
  return `${name} <${settings.senderAddress}>`;
}
