import "server-only";

import { auditSafe } from "@/lib/admin/audit";
import { formatDateTime } from "@/lib/admin/format";
import { signInLink, type SignInLink } from "@/lib/auth/links";
import { repos, type Repos } from "@/lib/data";
import { sendEmail } from "@/lib/email";
import { signInLinkMail } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { signInLinkDays } from "@sahan-sac/auth-kit/login-unlock";

// Automatic sign-in link renewal. A sign-in link lasts ADMIN_SIGN_IN_LINK_DAYS
// (default 14) from when it was made; signing in does not extend it. So the
// clock is User.signInLinkSentAt, the last time the account was given a link
// (emailed by an admin, emailed or copied by its owner, or sent here). Once
// that is RENEW_LEAD_DAYS from expiry, the daily cron emails a fresh one.
// Renewals stop for an account with no sign-in for DORMANT_DAYS, so an
// abandoned inbox is not sent a live link forever; an admin can still send
// one by hand, which restarts the clock.

/** Renew this many days before the last link expires: covers a missed or late daily run. */
export const RENEW_LEAD_DAYS = 3;
/** No sign-in (or, never signed in, no account creation) for this long stops renewals. */
export const DORMANT_DAYS = 60;
/** At most this many emails per run; the rest go out on the next run, oldest link first. */
export const RENEW_BATCH = 50;
/** Stop starting new sends after this long... */
const RENEW_BUDGET_MS = 30_000;
/** ...and give up on one send after this long, so a slow provider chain (up to
 * 15 s per provider, three providers) cannot outlive the 60 s function limit
 * with the account claimed and nothing sent. */
export const SEND_TIMEOUT_MS = 12_000;

const DAY_MS = 24 * 60 * 60 * 1000;

export type SignInLinkRenewDb = Pick<Repos, "users">;

export interface SignInLinkRenewDeps {
  db?: SignInLinkRenewDb;
  now?: number;
  /** Null link expiry means the hidden-login gate is off: plain /admin URLs never expire, nothing to renew. */
  link?: (now: number) => Promise<SignInLink>;
  send?: (to: string, rendered: { subject: string; html: string; text: string }, ref: string) => Promise<{ ok: boolean }>;
  record?: typeof auditSafe;
  linkDays?: number;
  sendTimeoutMs?: number;
}

/** The send cutoff: a link given at or before this is due for renewal. */
export function renewCutoff(now: number, linkDays: number): Date {
  return new Date(now - Math.max(1, linkDays - RENEW_LEAD_DAYS) * DAY_MS);
}

/**
 * Restarts the renewal clock after a person was given `link` by hand (emailed
 * or copied). Uses the link's own issue time, not now, so a link copied from
 * a page left open for days is still renewed before it expires. Best effort:
 * a failed write only means an earlier renewal.
 */
export async function recordSignInLinkGiven(
  userId: string,
  link: SignInLink,
  db: SignInLinkRenewDb = repos,
  linkDays = signInLinkDays(getEnv().ADMIN_SIGN_IN_LINK_DAYS),
): Promise<void> {
  if (!link.expiresAt) return;
  const issuedAt = new Date(link.expiresAt.getTime() - linkDays * DAY_MS);
  await db.users.advanceSignInLinkSentAt(userId, issuedAt).catch((err) => {
    log.warn("sign-in link: could not record the link given", { userId, error: String(err) });
  });
}

/** A timed-out send counts as failed; if it lands later, the retry is a harmless second link. */
function withTimeout(promise: Promise<{ ok: boolean }>, ms: number): Promise<{ ok: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ ok: boolean }>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false }), ms);
  });
  return Promise.race([promise.catch(() => ({ ok: false })), timeout]).finally(() => clearTimeout(timer));
}

export async function signInLinkRenewJob(deps: SignInLinkRenewDeps = {}): Promise<{ sent: number; failed: number; error?: string }> {
  const {
    db = repos,
    now = Date.now(),
    link = (at: number) => signInLink("/admin", at),
    send = (to, rendered, ref) => sendEmail({ to, ...rendered, category: "security", ref }),
    record = auditSafe,
  } = deps;
  let sent = 0;
  let failed = 0;
  try {
    // One link for the whole run: it carries no account, only an expiry.
    const fresh = await link(now);
    if (!fresh.expiresAt) return { sent, failed };
    const linkDays = deps.linkDays ?? signInLinkDays(getEnv().ADMIN_SIGN_IN_LINK_DAYS);
    const due = await db.users.listDueForSignInLink({
      sentBefore: renewCutoff(now, linkDays),
      activeSince: new Date(now - DORMANT_DAYS * DAY_MS),
      limit: RENEW_BATCH,
    });
    const stampedAt = new Date(now);
    const validUntil = formatDateTime(fresh.expiresAt);
    const started = Date.now();
    for (const user of due) {
      if (Date.now() - started > RENEW_BUDGET_MS) break;
      // Claim first, so an overlapping run (a retried cron, a manual "run now") skips this account.
      if (!(await db.users.swapSignInLinkSentAt(user.id, user.signInLinkSentAt, stampedAt))) continue;
      const rendered = signInLinkMail({ name: user.name, url: fresh.url, validUntil, renewal: true });
      const result = await withTimeout(send(user.email, rendered, `sign-in-link-renewal:${user.id}`), deps.sendTimeoutMs ?? SEND_TIMEOUT_MS);
      if (!result.ok) {
        failed++;
        // Hand the claim back so the next run retries; a lost restore only delays that by one link lifetime.
        await db.users.swapSignInLinkSentAt(user.id, stampedAt, user.signInLinkSentAt).catch((err) => {
          log.error("sign-in link renewal: could not release claim", { userId: user.id, error: String(err) });
        });
        continue;
      }
      sent++;
      // Mail already sent; a failed audit write must not count it as a failure.
      await record({
        action: "auth.sign_in_link.renewed",
        // No acting person; the role keeps a masked developer's row hidden like their own (lib/admin/audit-query.ts).
        actor: { role: user.role },
        entityType: "User",
        entityId: user.id,
        meta: { validUntil: fresh.expiresAt.toISOString() },
      });
    }
    if (sent || failed || due.length) log.info("sign-in link renewal cron", { due: due.length, sent, failed });
    return { sent, failed, error: failed ? `${failed} sign-in link email(s) failed to send` : undefined };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.error("sign-in link renewal cron failed", { error });
    return { sent, failed, error };
  }
}
