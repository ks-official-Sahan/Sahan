import "server-only";

import { signInLink } from "@/lib/auth/links";
import { repos } from "@/lib/data";
import type { FeedbackEmailField, FeedbackRow } from "@/lib/data/feedback";
import { sendEmail } from "@/lib/email";
import { feedbackApproved, feedbackNotify, feedbackThanks } from "@/lib/email/templates";
import { log } from "@/lib/log";
import { absoluteUrl } from "@/lib/site-url";

// The three Feedback emails. Each records its outcome on the row, so the
// admin detail page shows what was delivered. sendEmail never throws.

/** Who moderates Feedback: the fixed roles that hold feedback:approve. */
export const FEEDBACK_MODERATOR_ROLES = ["DEVELOPER", "SUPER_ADMIN"];

async function record(id: string, field: FeedbackEmailField, ok: boolean): Promise<void> {
  try {
    await repos.feedback.setEmailStatus(id, field, ok ? "SENT" : "FAILED");
  } catch (error) {
    log.error("feedback email status write failed", { id, field, error: error instanceof Error ? error.message : String(error) });
  }
}

/** One email to every active developer and super admin. The link signs them in, then opens this Feedback. */
export async function notifyModerators(feedback: FeedbackRow): Promise<void> {
  const moderators = await repos.users.listActiveByRoles(FEEDBACK_MODERATOR_ROLES);
  const to = [...new Set(moderators.map((user) => user.email.toLowerCase()))];
  if (to.length === 0) {
    log.warn("feedback has no moderator to notify", { id: feedback.id });
    await record(feedback.id, "notifyStatus", false);
    return;
  }
  const template = feedbackNotify({
    name: feedback.name,
    roleLine: feedback.roleLine,
    rating: feedback.rating,
    message: feedback.message,
    adminUrl: (await signInLink(`/admin/feedback/${feedback.id}`)).url,
  });
  // Bcc so moderators never see each other's addresses.
  const result = await sendEmail({ to: to[0]!, bcc: to.slice(1), subject: template.subject, html: template.html, text: template.text, category: "contact" });
  await record(feedback.id, "notifyStatus", result.ok);
}

export async function sendThanks(feedback: FeedbackRow): Promise<void> {
  const template = feedbackThanks({ name: feedback.name });
  const result = await sendEmail({ to: feedback.email, subject: template.subject, html: template.html, text: template.text, category: "contact" });
  await record(feedback.id, "thanksStatus", result.ok);
}

export async function sendApproved(feedback: FeedbackRow): Promise<void> {
  const template = feedbackApproved({ name: feedback.name, url: await absoluteUrl(`/feedback#feedback-${feedback.id}`) });
  const result = await sendEmail({ to: feedback.email, subject: template.subject, html: template.html, text: template.text, category: "contact" });
  await record(feedback.id, "approvedEmailStatus", result.ok);
}
