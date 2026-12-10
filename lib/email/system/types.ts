import type { EmailData, TemplateContent } from "./catalog";
import type { EmailSettings } from "./settings";
import type { AutomationState } from "./automation-state";

export type JobRow = {
  id: string;
  automation_key: string;
  idempotency_key: string;
  to_email: string | null;
  payload: Record<string, any>;
  order_id: string | null;
  send_after: string;
  status: string;
  attempts: number;
  max_attempts: number;
  created_by: string | null;
};

/** What an automation hands the worker: who, which template, which verified data. */
export type PreparedEmail = {
  to: string;
  templateKey: string;
  data: EmailData;
  kind?: "transactional" | "marketing" | "support";
  orderId?: string | null;
  customerId?: string | null;
  conversationId?: string | null;
  unsubscribeUrl?: string | null;
  marketingReason?: string | null;
  /** Replaces parts of the template's published copy (campaigns, AI-written follow-ups). */
  contentOverride?: Partial<TemplateContent>;
  /** Runs after the e-mail was sent (or test-blocked): marks state, schedules the next step. */
  after?: (outcome: { mode: "sent" | "test_blocked"; messageId: string | null }) => Promise<void>;
};

export type PrepareResult = PreparedEmail | { skip: string };

export type HandlerContext = { settings: EmailSettings; state: AutomationState; now: Date };

/**
 * One automation's send-time logic. `prepare` re-reads everything from the database and re-checks
 * every condition right before sending (order still paid, not cancelled, not delivered, consent
 * still given, product still in stock, ...). It returns `{ skip }` to drop the job with a reason.
 */
export type AutomationHandler = {
  prepare: (job: JobRow, ctx: HandlerContext) => Promise<PrepareResult>;
};
