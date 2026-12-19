import "server-only";

import { audit } from "@/lib/admin/audit";
import { invalidate } from "@/lib/cache/invalidate";
import { forSettings } from "@/lib/cache/plan";
import { TAGS } from "@/lib/cache/tags";
import { kv } from "@/lib/cache/redis";
import { repos, withTx } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { sendEmail } from "@/lib/email";
import { daysUntil, reminderDue, type ReminderDay } from "@/lib/github-feed/token-expiry";
import { getGitHubSnapshot } from "@/lib/github-feed/source";
import { log } from "@/lib/log";
import { getSettingSchema } from "@/lib/settings/schema";

// Daily check of the GITHUB_TOKEN expiry GitHub reports (lib/github-feed/token-expiry.ts).
// Emails the owner once per threshold (7, 1, 0 days before) and records what was sent,
// so a renewed token (new expiry date) starts a fresh set. The token is never logged or emailed.
// shortcut: the mail goes to RESEND_RECIPIENT_EMAILS like monitoring alerts. A claim in the key-value
// store (8 days) stops a second run, or a retry after a failed save, from sending the same reminder
// again; with the store unreachable the claim is skipped and a repeat is possible.

const KEY = "github.tokenReminder" as const;

const CLAIM_SECONDS = 8 * 24 * 60 * 60;
// While a send is in flight. Short, so a run killed mid-send does not lose the threshold.
const SENDING_SECONDS = 10 * 60;
// The feed serves a last good copy for up to 7 days. Its expiry may belong to a replaced token, so an old copy sends nothing.
// Two days, not one: the feed cache may hand a daily job the copy that the previous run refreshed.
const MAX_SNAPSHOT_AGE_MS = 48 * 60 * 60 * 1000;

/** The subject states the real days left: a catch-up run sends the 7-day reminder with fewer than 7 left. */
function subjectFor(daysLeft: number): string {
  if (daysLeft <= 0) return "GitHub token expires today";
  if (daysLeft === 1) return "GitHub token expires tomorrow";
  return `GitHub token expires in ${daysLeft} days`;
}

/** The stored record, read without the cached, default-on-error settings path: a failed read must stop the run, not look like "nothing sent". */
async function readSent() {
  const row = await repos.settings.find(KEY);
  const parsed = getSettingSchema(KEY).safeParse(row?.value ?? {});
  if (!parsed.success) throw new Error("stored token reminder record is invalid");
  return parsed.data;
}

export async function tokenExpiryJob(): Promise<{ ok: boolean; sent: ReminderDay | null; error?: string }> {
  try {
    const snapshot = await getGitHubSnapshot();
    const expiresAt = snapshot.tokenExpiresAt ?? null;
    if (expiresAt === null) return { ok: true, sent: null };
    if (Date.now() - Date.parse(snapshot.fetchedAt) > MAX_SNAPSHOT_AGE_MS) {
      log.warn("token expiry cron skipped: GitHub data is a stale copy", { fetchedAt: snapshot.fetchedAt });
      return { ok: true, sent: null };
    }
    const sent = await readSent();
    const due = reminderDue(expiresAt, Date.now(), sent);
    if (due === null) return { ok: true, sent: null };

    const recipients = getEnv().RESEND_RECIPIENT_EMAILS || [];
    if (recipients.length === 0) return { ok: false, sent: null, error: "no RESEND_RECIPIENT_EMAILS set" };

    const date = `${expiresAt.slice(0, 16).replace("T", " ")} UTC`;
    const body = `The GITHUB_TOKEN this site uses to read your GitHub data expires on ${date}. After that the GitHub feed and the GitHub section of the about page stop updating. Create a new GitHub token, update the GITHUB_TOKEN environment variable, and redeploy.`;
    // One run at a time per expiry and threshold. A failed send releases the claim, so a retry can send;
    // an accepted send keeps it for 8 days, so a failed save below cannot repeat the mail.
    const claim = `github:token-reminder:${expiresAt}:${due}`;
    const claimed = await kv.set(claim, "1", { nx: true, ttlSeconds: SENDING_SECONDS }).catch(() => true);
    if (!claimed) return { ok: true, sent: null };
    const release = () => kv.del(claim).catch(() => undefined);

    let result: Awaited<ReturnType<typeof sendEmail>>;
    try {
      result = await sendEmail({
        to: recipients,
        subject: subjectFor(daysUntil(expiresAt, Date.now())),
        text: body,
        html: `<p>${body}</p>`,
        category: "security",
      });
    } catch (error) {
      await release();
      throw error;
    }
    if (!result.ok) {
      await release();
      return { ok: false, sent: null, error: "reminder email not sent" };
    }
    await kv.set(claim, "1", { ttlSeconds: CLAIM_SECONDS }).catch(() => undefined);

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
