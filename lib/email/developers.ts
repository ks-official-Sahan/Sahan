import "server-only";

import { MAX_RECIPIENTS } from "@sahan-sac/email-kit/guards";
import type { Rendered } from "@sahan-sac/email-kit/layout";

import { SUPER_ROLE } from "@/lib/auth/kit-config";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import { sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { kept } from "@/lib/neon/kept";

/**
 * Mails every active developer (SUPER_ROLE is DEVELOPER in code). When the
 * database cannot name them, the configured owner addresses get it instead: an
 * alert about a database outage must not need the database.
 */
export async function mailDevelopers(message: Rendered): Promise<boolean> {
  // One read for each stretch of rest: an alert while the database rests must not wake it.
  const recipients = await kept("email", ["developer-emails"], [TAGS.neonRest], () => repos.users.activeEmailsByRole(SUPER_ROLE)).catch((error: unknown) => {
    log.warn("developer addresses unavailable, using the configured recipients", { error: String(error) });
    return getEnv().RESEND_RECIPIENT_EMAILS ?? [];
  });
  let ok = true;
  for (let start = 0; start < recipients.length; start += MAX_RECIPIENTS) {
    const result = await sendEmail({
      to: recipients.slice(start, start + MAX_RECIPIENTS),
      subject: message.subject,
      html: message.html,
      text: message.text,
      // No AI or integration category exists in the email kit; "security" is the closest operational class.
      category: "security",
    });
    if (!result.ok) ok = false;
  }
  return ok && recipients.length > 0;
}
