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
  owner_handling: "Ägaren har själv svarat kunden de senaste 14 dagarna",
  unverified_fact: "Svaret nämner uppgifter som inte finns i underlaget",
  unverified_link: "Svaret innehåller en länk som inte är verifierad",
  chinese_text: "Svaret innehåller kinesisk text",
  old_order_offer: "Ordern är gammal: erbjud ingen delåterbetalning. Följ \"Retur av gammal order\" i butiksinformationen",
  off_topic_delivery: "Kunden skriver om en retur, men svaret tar upp leverans eller spårning. Stryk det och svara bara på returen",
  first_person: "Svaret skriver \"jag\" i stället för \"vi\"",
  negative_tone: "Svaret är negativt om leveransen (till exempel försenad, dröjer, tyvärr, leveranstiden har passerats, spårningen står still). Skriv om det positivt och lugnande: beställningen är skickad och på väg, ge spårningslänken och tacka för tålamodet",
  empty_reply: "Svaret är tomt",
} as const;

export const MAX_REVISIONS = 2;

/**
 * A reply about a return must not talk about where the parcel is, unless the customer asked about
 * it: whoever wants to return an item has usually already received it.
 */
export function offTopicDelivery(category: string, customerText: string, reply: string): boolean {
  if (category !== "return") return false;
  const asked = /leverans|levere|spår(a|nin)|fraktbolag|inte (fått|kommit)|när kommer|var är|på väg|track|deliver|arriv|not received|where is/i.test(customerText);
  return !asked && /på väg|under transport|spårning|sorteringscentral|inte levererat|on (its|the) way|in transit|tracking/i.test(reply);
}

/**
 * The owner's rule: replies about an order or a delivery are positive and reassuring. Words that
 * point out a delay or a problem with the delivery send the reply back for a rewrite.
 */
const NEGATIVE_DELIVERY = /försen|dröj|tyvärr|(leveranstiden|leveransdatumet|beräknade tiden|uppskattade tiden|tiden) (har )?(passerat|passerades|gått ut)|står still|stått still|inte (har )?uppdaterats|inte uppdaterad|längre tid än (normalt|vanligt|beräknat|väntat)|ligger efter|ber (dig )?om ursäkt för (att )?(paketet|leveransen|väntan|förseningen|den långa)|kan (tyvärr )?inte ge (något|ett) (exakt )?(leverans)?datum|unfortunately|delayed|delay/i;

export function negativeTone(category: string, reply: string): boolean {
  if (category !== "delivery" && category !== "order") return false;
  return NEGATIVE_DELIVERY.test(reply);
}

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
  /** The owner has answered this customer by hand in the last 14 days. */
  ownerRepliedRecently?: boolean;
  guardReasons: Array<"unverified_fact" | "unverified_link" | "chinese_text" | "first_person" | "off_topic_delivery" | "old_order_offer" | "negative_tone">;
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
  // The owner is handling this customer: Claude only proposes, it never overrides the owner.
  if (input.ownerRepliedRecently) reasons.add("owner_handling");
  if (mode === "approval") reasons.add("mode_approval");
  if (input.testMode && !isTestRecipient(input.recipient, input.testRecipients)) reasons.add("test_mode");

  return { mode, action: reasons.size ? "draft" : "send", reasons: [...reasons], ownerRules: [...ownerRules] };
}
