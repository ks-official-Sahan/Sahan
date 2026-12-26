import "server-only";

import { formatDateTime } from "@/lib/admin/format";
import { signInLink } from "@/lib/auth/links";
import type { InquiryRow } from "@/lib/data/inquiries";
import { sendEmail } from "@/lib/email";
import { contactAutoReply, contactNotify } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { saver, type Save } from "@/lib/neon/outbox";

// `save` is the writer of the request that took the lead. While the database
// rests the lead itself waits in the queue, and the same writer puts these
// status writes behind it, so they never reach the database before the row.

export async function notifyOwner(inquiry: InquiryRow, save: Save = saver("forms")): Promise<void> {
  const env = getEnv();
  const recipients = env.RESEND_RECIPIENT_EMAILS || [];
  if (recipients.length === 0) {
    return;
  }

  const template = contactNotify({
    name: inquiry.name,
    email: inquiry.email,
    subject: inquiry.topic || undefined,
    message: inquiry.message,
    receivedAt: formatDateTime(inquiry.createdAt),
    // The owner may read this on a device that is not unlocked or signed in.
    adminUrl: (await signInLink(`/admin/leads/${inquiry.id}`)).url,
  });

  const result = await sendEmail({
    to: recipients,
    cc: env.RESEND_CC_EMAILS || [],
    bcc: env.RESEND_BCC_EMAILS || [],
    subject: template.subject,
    html: template.html,
    text: template.text,
    category: "contact",
    replyTo: inquiry.email,
  });

  await recordOutcome(save, inquiry.id, "notify", "emailStatus", result);
}

/** Mails a lead that could not be stored. True when the email went out: it is then the only copy. */
export async function mailLeadOnly(lead: Pick<InquiryRow, "name" | "email" | "topic" | "message" | "phone">): Promise<boolean> {
  const env = getEnv();
  const recipients = env.RESEND_RECIPIENT_EMAILS || [];
  if (recipients.length === 0) return false;
  const template = contactNotify({
    name: lead.name,
    email: lead.email,
    subject: lead.topic || undefined,
    message: `${lead.message}${lead.phone ? `\n\nPhone: ${lead.phone}` : ""}\n\nThe database was not answering, so this message is not in the admin. Keep this email.`,
    receivedAt: formatDateTime(new Date()),
  });
  const result = await sendEmail({ to: recipients, subject: template.subject, html: template.html, text: template.text, category: "contact", replyTo: lead.email });
  return result.ok;
}

export async function sendAutoReply(inquiry: InquiryRow, save: Save = saver("forms")): Promise<void> {
  const template = contactAutoReply({ name: inquiry.name });

  const result = await sendEmail({
    to: inquiry.email,
    subject: template.subject,
    html: template.html,
    text: template.text,
    category: "contact",
  });

  await recordOutcome(save, inquiry.id, "auto-reply", "autoReplyStatus", result);
}

/** Records every attempt and updates the inquiry's status for one send. Never throws. Exported for its test. */
export async function recordOutcome(
  save: Save,
  inquiryId: string,
  kind: Parameters<typeof recordEmailEvent>[2],
  field: Parameters<typeof updateInquiryEmailStatus>[2],
  result: Parameters<typeof recordEmailEvent>[3]
): Promise<void> {
  // Independent, and each catches its own error, so they run together.
  await Promise.all([recordEmailEvent(save, inquiryId, kind, result), updateInquiryEmailStatus(save, inquiryId, field, result.ok ? "SENT" : "FAILED")]);
}

async function recordEmailEvent(
  save: Save,
  inquiryId: string,
  kind: "notify" | "auto-reply",
  result: { ok: boolean; provider: string | null; messageId?: string; errorClass?: string; attempts: Array<{ provider: string; ok: boolean; errorClass?: string }> }
): Promise<void> {
  try {
    // Record the final result
    const errorText = result.errorClass ? result.errorClass.slice(0, 500) : null;
    await save([
      "inquiries",
      "addEmailEvent",
      {
        inquiryId,
        kind,
        provider: result.provider || "none",
        ok: result.ok,
        messageId: result.messageId || null,
        error: result.ok ? null : errorText,
        // The time of the send, not of a later save from the queue.
        createdAt: new Date(),
      },
    ]);
  } catch (error) {
    log.error("Failed to record email event", { inquiryId, kind, error: (error as Error).message });
  }
}

async function updateInquiryEmailStatus(
  save: Save,
  inquiryId: string,
  field: "emailStatus" | "autoReplyStatus",
  status: "SENT" | "FAILED"
): Promise<void> {
  try {
    await save(["inquiries", "update", inquiryId, field === "emailStatus" ? { emailStatus: status } : { autoReplyStatus: status }]);
  } catch (error) {
    log.error("Failed to update inquiry email status", { inquiryId, field, error: (error as Error).message });
  }
}
