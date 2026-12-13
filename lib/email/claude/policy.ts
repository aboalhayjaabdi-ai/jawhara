import type { AiCategory, AiMode, AiSettings, ApprovalRule } from "@/lib/email/system/settings";
import { AI_RAISABLE_RULES, effectiveMode } from "@/lib/email/ai/rules";

/**
 * What happens with a reply Claude wrote for a Gmail thread. Deterministic and side-effect free:
 * Claude only proposes; whether the reply is sent, left as a Gmail draft or skipped is decided here.
 *
 *  send   Claude replies in the Gmail thread now.
 *  draft  Claude leaves a Gmail draft in the thread; the owner sends it (Gmail or admin).
 *  revise The reply mentions something the facts do not back (link, order or tracking number):
 *         Claude must rewrite it. After the allowed attempts it becomes a draft.
 *  skip   Manual mode for this kind of case: Claude writes nothing.
 *
 * Rules the case raises (refund, complaint, ...) never stop the answer by themselves: the owner is
 * told what to do (`ownerAction`). Only the rules the owner turned on in `holdRules` hold the reply.
 */

export const GMAIL_SYSTEM_REASONS = {
  mode_manual: "Manuellt läge för den här ärendetypen",
  mode_approval: "Läget för den här ärendetypen kräver godkännande",
  test_mode: "Testläge: skickas bara till testadresserna",
  auto_limit: "Max antal automatiska svar i tråden är nått",
  customer_limit: "Kunden har redan fått två automatiska svar det senaste dygnet",
  owner_handling: "Ägaren har själv svarat kunden de senaste 14 dagarna",
  unverified_fact: "Svaret nämner uppgifter som inte finns i underlaget",
  unverified_link: "Svaret innehåller en länk som inte är verifierad",
  chinese_text: "Svaret innehåller kinesisk text",
  first_person: "Svaret skriver \"jag\" i stället för \"vi\"",
  empty_reply: "Svaret är tomt",
} as const;

export const MAX_REVISIONS = 2;
export const MAX_AUTO_REPLIES_PER_CUSTOMER_DAY = 2;

const ORDER_CATEGORIES = new Set<AiCategory>(["delivery", "order", "return", "complaint", "payment"]);

export type GmailDecisionInput = {
  ai: AiSettings;
  testMode: boolean;
  testRecipients: string[];
  recipient: string;
  category: AiCategory;
  sentiment: string;
  confidence: number;
  raised: string[];
  missingInfo: string[];
  identityVerified: boolean;
  firstContact: boolean;
  autoRepliesInThread: number;
  /** Replies Claude has sent to this customer (all threads) in the last 24 hours. */
  autoRepliesToCustomer24h?: number;
  /** The owner has answered this customer by hand in the last 14 days. */
  ownerRepliedRecently?: boolean;
  guardReasons: Array<"unverified_fact" | "unverified_link" | "chinese_text" | "first_person">;
  replyLength: number;
  /** 1 for the first proposal, 2 after one revision, ... */
  attempt: number;
};

export type GmailDecision = {
  mode: AiMode;
  action: "send" | "draft" | "revise" | "skip";
  /** Why the reply is held, revised or skipped (empty when sent). */
  reasons: string[];
  /** Rules the case raised: the owner gets an "action needed" notice for these. */
  ownerRules: ApprovalRule[];
};

export function isTestRecipient(recipient: string, testRecipients: string[]): boolean {
  const r = recipient.trim().toLowerCase();
  return testRecipients.some((t) => t.trim().toLowerCase() === r);
}

export function decideGmail(input: GmailDecisionInput): GmailDecision {
  const mode = effectiveMode(input.ai, input.category);
  const raisable = new Set<string>(AI_RAISABLE_RULES);
  const ownerRules = new Set<ApprovalRule>();
  for (const r of input.raised) if (raisable.has(r)) ownerRules.add(r as ApprovalRule);
  if (input.category === "complaint") ownerRules.add("complaint");
  if (input.sentiment === "very_negative") ownerRules.add("very_unhappy");

  // Rules detected by the system (not by Claude); they only matter if the owner holds on them.
  const detected = new Set<ApprovalRule>(ownerRules);
  if (input.missingInfo.length) detected.add("insufficient_info");
  if (!input.identityVerified && ORDER_CATEGORIES.has(input.category)) detected.add("unverified_identity");
  if (input.confidence < input.ai.minConfidenceForAuto) detected.add("low_confidence");
  if (input.firstContact) detected.add("first_contact");

  if (mode === "manual") return { mode, action: "skip", reasons: ["mode_manual"], ownerRules: [...ownerRules] };

  if (input.replyLength < 2) {
    return input.attempt < MAX_REVISIONS
      ? { mode, action: "revise", reasons: ["empty_reply"], ownerRules: [...ownerRules] }
      : { mode, action: "draft", reasons: ["empty_reply"], ownerRules: [...ownerRules] };
  }
  if (input.guardReasons.length) {
    if (input.attempt < MAX_REVISIONS) return { mode, action: "revise", reasons: [...input.guardReasons], ownerRules: [...ownerRules] };
  }

  const reasons = new Set<string>(input.guardReasons);
  for (const r of detected) if (input.ai.holdRules?.[r]) reasons.add(r);
  if (input.autoRepliesInThread >= input.ai.maxAutoRepliesPerThread) reasons.add("auto_limit");
  // The customer must not be flooded: after two automatic replies in a day the owner decides.
  if ((input.autoRepliesToCustomer24h ?? 0) >= MAX_AUTO_REPLIES_PER_CUSTOMER_DAY) reasons.add("customer_limit");
  // The owner is handling this customer: Claude only proposes, it never overrides the owner.
  if (input.ownerRepliedRecently) reasons.add("owner_handling");
  if (mode === "approval") reasons.add("mode_approval");
  if (input.testMode && !isTestRecipient(input.recipient, input.testRecipients)) reasons.add("test_mode");

  return { mode, action: reasons.size ? "draft" : "send", reasons: [...reasons], ownerRules: [...ownerRules] };
}
