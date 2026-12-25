import "server-only";

import { signInLink } from "@/lib/auth/links";
import { repos } from "@/lib/data";
import type { FeedbackEmailField, FeedbackRow } from "@/lib/data/feedback";
import { sendEmail } from "@/lib/email";
import { feedbackApproved, feedbackNotify, feedbackThanks } from "@/lib/email/templates";
import { TAGS } from "@/lib/cache/tags";
import { log } from "@/lib/log";
import { kept } from "@/lib/neon/kept";
import { saver, type Save } from "@/lib/neon/outbox";
import { absoluteUrl } from "@/lib/site-url";

// The three Feedback emails. Each records its outcome on the row, so the
// admin detail page shows what was delivered. sendEmail never throws.

/** Who moderates Feedback: the fixed roles that hold feedback:approve. */
export const FEEDBACK_MODERATOR_ROLES = ["DEVELOPER", "SUPER_ADMIN"];

/**
 * `save` is the writer of the public post that took the Feedback: while the
 * database rests the row waits in the queue, and its status follows it there.
 * The admin's email (sendApproved) has none and writes to the database itself.
 */
async function record(id: string, field: FeedbackEmailField, ok: boolean, save?: Save): Promise<void> {
  const status = ok ? "SENT" : "FAILED";
  try {
    await (save ? save(["feedback", "setEmailStatus", id, field, status]) : repos.feedback.setEmailStatus(id, field, status));
  } catch (error) {
    log.error("feedback email status write failed", { id, field, error: error instanceof Error ? error.message : String(error) });
  }
}

/** One email to every active developer and super admin. The link signs them in, then opens this Feedback. */
export async function notifyModerators(feedback: FeedbackRow, save: Save = saver("forms")): Promise<void> {
  // While the database rests, the addresses come from a saved copy that lasts until the rest ends.
  const emails = await kept("forms", ["feedback-moderators"], [TAGS.neonRest], async () =>
    (await repos.users.listActiveByRoles(FEEDBACK_MODERATOR_ROLES)).map((user) => user.email.toLowerCase()),
  );
  const to = [...new Set(emails)];
  if (to.length === 0) {
    log.warn("feedback has no moderator to notify", { id: feedback.id });
    await record(feedback.id, "notifyStatus", false, save);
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
  await record(feedback.id, "notifyStatus", result.ok, save);
}

export async function sendThanks(feedback: FeedbackRow, save: Save = saver("forms")): Promise<void> {
  const template = feedbackThanks({ name: feedback.name });
  const result = await sendEmail({ to: feedback.email, subject: template.subject, html: template.html, text: template.text, category: "contact" });
  await record(feedback.id, "thanksStatus", result.ok, save);
}

export async function sendApproved(feedback: FeedbackRow): Promise<void> {
  const template = feedbackApproved({ name: feedback.name, url: await absoluteUrl(`/feedback#feedback-${feedback.id}`) });
  const result = await sendEmail({ to: feedback.email, subject: template.subject, html: template.html, text: template.text, category: "contact" });
  await record(feedback.id, "approvedEmailStatus", result.ok);
}
