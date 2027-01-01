import { supabaseService } from "@/lib/supabase/service-client";
import type { Decision, Method } from "./rules";

if (typeof window !== "undefined") {
  throw new Error("lib/payment-review/store.ts must never be imported into client code");
}

export type ReviewMode = "off" | "test" | "live";
export type ReviewSettings = {
  mode: ReviewMode;
  live_started_at: string | null;
  terms_confirmed_at: string | null;
  test_order_confirmed_at: string | null;
  diagnostics: { lastRunAt?: string; scopes?: string[]; lastError?: string | null };
};

export type Review = {
  order_id: string;
  action_mode: "test" | "live";
  method: Method | null;
  method_name: string | null;
  klarna_category: string | null;
  evidence: Record<string, unknown> | null;
  decision: Decision;
  decision_reason: string | null;
  decided_at: string | null;
  decided_by: string | null;
  authorization_expires_at: string | null;
  hold_status: "held" | "released" | "failed" | null;
  capture_status: "requested" | "done" | "failed" | null;
  capture_requested_at: string | null;
  capture_attempts: number;
  cancel_status: "requested" | "done" | "failed" | null;
  cancel_requested_at: string | null;
  cancel_attempts: number;
  cancelled_at: string | null;
  refund_status: "voided" | "pending" | "done" | "failed" | "not_needed" | null;
  discount_id: string | null;
  discount_code: string | null;
  discount_status: "created" | "failed" | null;
  email_status: "sending" | "sent" | "failed" | "no_address" | null;
  email_claimed_at: string | null;
  email_sent_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
};

/** Throws when the settings cannot be read: callers must never guess the mode. */
export async function getReviewSettings(): Promise<ReviewSettings> {
  const { data, error } = await supabaseService.from("payment_review_settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error(`payment_review_settings: ${error.message}`);
  if (!data) throw new Error("payment_review_settings: row missing");
  return data as ReviewSettings;
}

export async function getReview(orderId: string): Promise<Review | null> {
  const { data, error } = await supabaseService.from("payment_reviews").select("*").eq("order_id", orderId).maybeSingle();
  if (error) throw new Error(`payment_reviews: ${error.message}`);
  return (data as Review) ?? null;
}
