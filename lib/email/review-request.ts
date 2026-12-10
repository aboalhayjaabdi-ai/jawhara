import { sendEmail, type SendEmailResult } from "./send";
import { reviewRequestTemplate, type ReviewRequestItem } from "./templates";
import { getLiveEmailTemplate } from "@/lib/admin/email-templates";

if (typeof window !== "undefined") {
  throw new Error("lib/email/review-request.ts must never be imported into client code");
}

export async function sendReviewRequestEmail(params: {
  to: string;
  orderNumber: string;
  items: ReviewRequestItem[];
  subjectPrefix?: string;
  orderId?: string | null;
}): Promise<SendEmailResult> {
  const { to, subjectPrefix, orderId, ...templateParams } = params;
  const content = await getLiveEmailTemplate("review_request");
  const { subject, html } = reviewRequestTemplate(content, templateParams);
  return sendEmail(
    { to, subject: `${subjectPrefix ?? ""}${subject}`, html },
    { meta: { automationKey: "review_request", templateKey: "review_request", orderId: orderId ?? null, isTest: !!subjectPrefix } }
  );
}
