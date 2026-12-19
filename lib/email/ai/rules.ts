import { APPROVAL_RULES, type AiCategory, type AiMode, type AiSettings, type ApprovalRule } from "@/lib/email/system/settings";

/** Reasons the system itself adds (not admin-toggleable rules). */
export const SYSTEM_REASONS = {
  mode_approval: "Läget för den här ärendetypen kräver godkännande",
  test_mode: "Testläge: AI-svar skickas aldrig automatiskt",
  auto_limit: "Max antal automatiska svar i tråden är nått",
  ai_flagged: "AI:n bedömer att en människa bör titta på ärendet",
  unverified_fact: "Svaret nämner uppgifter som inte finns i underlaget",
  unverified_link: "Svaret innehåller en länk som inte är verifierad",
  chinese_text: "Svaret innehåller kinesisk text",
  first_person: "Svaret skriver \"jag\" i stället för \"vi\"",
  attachments: "Kunden har skickat bilagor som AI:n inte har läst",
  mode_manual: "Manuellt läge för den här ärendetypen",
  empty_reply: "Svaret är tomt",
} as const;
export type SystemReason = keyof typeof SYSTEM_REASONS;

const RULE_LABELS = new Map<string, string>(APPROVAL_RULES.map(([k, l]) => [k, l]));

export function reasonLabel(key: string): string {
  return RULE_LABELS.get(key) ?? (SYSTEM_REASONS as Record<string, string>)[key] ?? key;
}

/** Rules the model may raise itself (the rest are decided by the system). */
export const AI_RAISABLE_RULES: ApprovalRule[] = [
  "refund",
  "return_decision",
  "complaint",
  "compensation",
  "discount",
  "order_change",
  "cancellation",
  "payment_dispute",
  "legal",
  "serious_complaint",
  "lost_parcel",
  "very_unhappy",
  "insufficient_info",
];

const ORDER_CATEGORIES = new Set<AiCategory>(["delivery", "order", "return", "complaint", "payment"]);

export type DecisionInput = {
  ai: AiSettings;
  testMode: boolean;
  category: AiCategory;
  sentiment: string;
  confidence: number;
  aiReasons: string[];
  missingInfo: string[];
  needsHuman: boolean;
  identityVerified: boolean;
  firstContact: boolean;
  autoRepliesInThread: number;
  hasAttachments: boolean;
  guardReasons: SystemReason[];
};

export type Decision = { mode: AiMode; send: "auto" | "approval" | "manual"; reasons: string[] };

export function effectiveMode(ai: AiSettings, category: AiCategory): AiMode {
  return ai.categoryModes?.[category] ?? ai.mode;
}

/**
 * Decides what happens with an AI draft. Deterministic and side-effect free so it can be tested:
 * the model only suggests; whether anything is sent without a human is decided here.
 */
export function decide(input: DecisionInput): Decision {
  const mode = effectiveMode(input.ai, input.category);
  const rules = input.ai.approvalRules;
  const reasons = new Set<string>();
  const on = (r: ApprovalRule) => rules[r] !== false;

  for (const r of input.aiReasons) {
    if ((AI_RAISABLE_RULES as string[]).includes(r) && on(r as ApprovalRule)) reasons.add(r);
  }
  if (input.category === "complaint" && on("complaint")) reasons.add("complaint");
  if (input.category === "payment" && on("payment_dispute") && input.aiReasons.includes("payment_dispute")) reasons.add("payment_dispute");
  if (input.sentiment === "very_negative" && on("very_unhappy")) reasons.add("very_unhappy");
  if (input.missingInfo.length && on("insufficient_info")) reasons.add("insufficient_info");
  if (!input.identityVerified && ORDER_CATEGORIES.has(input.category) && on("unverified_identity")) reasons.add("unverified_identity");
  if (input.confidence < input.ai.minConfidenceForAuto && on("low_confidence")) reasons.add("low_confidence");
  if (input.firstContact && on("first_contact")) reasons.add("first_contact");
  if (input.needsHuman) reasons.add("ai_flagged");
  if (input.hasAttachments) reasons.add("attachments");
  for (const g of input.guardReasons) reasons.add(g);
  if (input.autoRepliesInThread >= input.ai.maxAutoRepliesPerThread) reasons.add("auto_limit");

  if (mode === "manual") return { mode, send: "manual", reasons: [...reasons] };
  if (mode === "approval") reasons.add("mode_approval");
  if (input.testMode) reasons.add("test_mode");
  return { mode, send: reasons.size === 0 ? "auto" : "approval", reasons: [...reasons] };
}
