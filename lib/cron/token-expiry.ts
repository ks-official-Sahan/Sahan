import "server-only";

import { audit } from "@/lib/admin/audit";
import { invalidate } from "@/lib/cache/invalidate";
import { forSettings } from "@/lib/cache/plan";
import { TAGS } from "@/lib/cache/tags";
import { withTx } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { sendEmail } from "@/lib/email";
import { reminderDue, type ReminderDay } from "@/lib/github-feed/token-expiry";
import { getGitHubSnapshot } from "@/lib/github-feed/source";
import { log } from "@/lib/log";
import { getSettingSchema } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";

// Daily check of the GITHUB_TOKEN expiry GitHub reports (lib/github-feed/token-expiry.ts).
// Emails the owner once per threshold (7, 1, 0 days before) and records what was sent,
// so a renewed token (new expiry date) starts a fresh set. The token is never logged or emailed.
// shortcut: the mail goes to RESEND_RECIPIENT_EMAILS like monitoring alerts; a send that succeeds
// but a failed save can repeat the mail on the next run.

const KEY = "github.tokenReminder" as const;

const SUBJECT: Record<ReminderDay, string> = {
  7: "GitHub token expires in 7 days",
  1: "GitHub token expires tomorrow",
  0: "GitHub token expires today",
};

export async function tokenExpiryJob(): Promise<{ ok: boolean; sent: ReminderDay | null; error?: string }> {
  try {
    const snapshot = await getGitHubSnapshot();
    const expiresAt = snapshot.tokenExpiresAt ?? null;
    const sent = await getSetting(KEY);
    const due = reminderDue(expiresAt, Date.now(), sent);
    if (due === null || expiresAt === null) return { ok: true, sent: null };

    const recipients = getEnv().RESEND_RECIPIENT_EMAILS || [];
    if (recipients.length === 0) return { ok: false, sent: null, error: "no RESEND_RECIPIENT_EMAILS set" };

    const date = `${expiresAt.slice(0, 16).replace("T", " ")} UTC`;
    const body = `The GITHUB_TOKEN this site uses to read your GitHub data expires on ${date}. After that the GitHub feed and the GitHub section of the about page stop updating. Create a new GitHub token, update the GITHUB_TOKEN environment variable, and redeploy.`;
    const result = await sendEmail({
      to: recipients,
      subject: SUBJECT[due],
      text: body,
      html: `<p>${body}</p>`,
      category: "security",
    });
    if (!result.ok) return { ok: false, sent: null, error: "reminder email not sent" };

    // Only a sent mail is recorded. A renewed token starts the set again.
    const thresholds = sent.expiresAt === expiresAt ? sent.thresholds : [];
    await saveReminder({ expiresAt, thresholds: [...thresholds, due] });
    return { ok: true, sent: due };
  } catch (error) {
    log.error("token expiry cron failed", { error: String(error) });
    return { ok: false, sent: null, error: String(error) };
  }
}

async function saveReminder(value: { expiresAt: string; thresholds: number[] }): Promise<void> {
  const validated = getSettingSchema(KEY).parse(value);
  await withTx(async (tx) => {
    await tx.settings.upsert(KEY, validated, null);
    await audit({ action: "github.token_reminder.sent", entityType: "Setting", entityId: KEY, after: validated }, tx);
  });
  const plan = forSettings();
  await invalidate({ tags: [...new Set([`settings:${KEY}`, TAGS.settings, ...plan.tags])], paths: plan.paths });
}
