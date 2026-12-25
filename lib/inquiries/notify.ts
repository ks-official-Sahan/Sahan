import "server-only";

import { signInLink } from "@/lib/auth/links";
import { repos } from "@/lib/data";
import type { InquiryRow } from "@/lib/data/inquiries";
import { sendEmail } from "@/lib/email";
import { contactAutoReply, contactNotify } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";

export async function notifyOwner(inquiry: InquiryRow): Promise<void> {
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
    receivedAt: inquiry.createdAt.toLocaleString(),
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

  await recordOutcome(inquiry.id, "notify", "emailStatus", result);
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
    receivedAt: new Date().toLocaleString(),
  });
  const result = await sendEmail({ to: recipients, subject: template.subject, html: template.html, text: template.text, category: "contact", replyTo: lead.email });
  return result.ok;
}

export async function sendAutoReply(inquiry: InquiryRow): Promise<void> {
  const template = contactAutoReply({ name: inquiry.name });

  const result = await sendEmail({
    to: inquiry.email,
    subject: template.subject,
    html: template.html,
    text: template.text,
    category: "contact",
  });

  await recordOutcome(inquiry.id, "auto-reply", "autoReplyStatus", result);
}

/** Records every attempt and updates the inquiry's status for one send. */
async function recordOutcome(
  inquiryId: string,
  kind: Parameters<typeof recordEmailEvent>[1],
  field: Parameters<typeof updateInquiryEmailStatus>[1],
  result: Parameters<typeof recordEmailEvent>[2]
): Promise<void> {
  // Independent, and each catches its own error, so they run together.
  await Promise.all([recordEmailEvent(inquiryId, kind, result), updateInquiryEmailStatus(inquiryId, field, result.ok ? "SENT" : "FAILED")]);
}

async function recordEmailEvent(
  inquiryId: string,
  kind: "notify" | "auto-reply",
  result: { ok: boolean; provider: string | null; messageId?: string; errorClass?: string; attempts: Array<{ provider: string; ok: boolean; errorClass?: string }> }
): Promise<void> {
  try {
    // Record the final result
    const errorText = result.errorClass ? result.errorClass.slice(0, 500) : null;
    await repos.inquiries.addEmailEvent({
      inquiryId,
      kind,
      provider: result.provider || "none",
      ok: result.ok,
      messageId: result.messageId || null,
      error: result.ok ? null : errorText,
    });
  } catch (error) {
    log.error("Failed to record email event", { inquiryId, kind, error: (error as Error).message });
  }
}

async function updateInquiryEmailStatus(
  inquiryId: string,
  field: "emailStatus" | "autoReplyStatus",
  status: "SENT" | "FAILED"
): Promise<void> {
  try {
    await repos.inquiries.update(inquiryId, { [field]: status });
  } catch (error) {
    log.error("Failed to update inquiry email status", { inquiryId, field, error: (error as Error).message });
  }
}
