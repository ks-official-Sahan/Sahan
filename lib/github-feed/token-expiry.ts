// GitHub reports a token's expiry in the github-authentication-token-expiration
// response header (format: "2027-03-01 08:00:00 UTC"). Pure, so the cron job
// and the tests share one rule.

const DAY_MS = 86_400_000;
const THRESHOLDS = [7, 1, 0] as const;
export type ReminderDay = 7 | 1 | 0;

export interface SentReminder {
  expiresAt: string | null;
  thresholds: number[];
}

export function parseTokenExpiry(header: string | null): string | null {
  if (!header) return null;
  const normalized = header.trim().replace(" UTC", "Z").replace(" +0000", "Z").replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T");
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** Whole UTC calendar days from now to the expiry: 0 on the day itself, whatever the hour. */
export function daysUntil(expiresAt: string, nowMs: number): number {
  const day = (ms: number) => Math.floor(ms / DAY_MS);
  return day(Date.parse(expiresAt)) - day(nowMs);
}

/** The most urgent threshold still due (UTC calendar days left), or null when nothing is owed. An expired token owes nothing. */
export function reminderDue(expiresAt: string | null, nowMs: number, sent: SentReminder | null): ReminderDay | null {
  if (!expiresAt) return null;
  const expMs = Date.parse(expiresAt);
  if (Number.isNaN(expMs)) return null;
  const daysLeft = daysUntil(expiresAt, nowMs);
  // Past its date owes nothing. On its date the mail still goes, even when the hour has passed before the daily job runs.
  if (daysLeft < 0) return null;
  if (daysLeft > 7) return null;
  const due: ReminderDay = daysLeft === 0 ? 0 : daysLeft === 1 ? 1 : 7;
  if (!sent || sent.expiresAt !== expiresAt) return due;
  // A smaller threshold already sent means a more urgent mail went out: nothing more to say.
  const covered = THRESHOLDS.filter((t) => t <= due).some((t) => sent.thresholds.includes(t));
  return covered ? null : due;
}
