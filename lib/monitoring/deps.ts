import "server-only";

import { randomUUID } from "node:crypto";

import { kv } from "@/lib/cache/redis";
import { TAGS } from "@/lib/cache/tags";
import { repos, withTx } from "@/lib/data";
import type { RunnableMonitor } from "@/lib/data/monitoring";
import type { RunScope } from "./run";
import { sendEmail } from "@/lib/email";
import { MAX_RECIPIENTS } from "@sahan-sac/email-kit/guards";
import { monitorAlert } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { keepSealed, readSealed } from "@/lib/neon/kept";
import { databaseOnHold, databaseResting } from "@/lib/neon/rest";
import { siteOrigins } from "@/lib/site-url";

import type { Carried, PassDeps, Snapshot } from "./quiet";
import { alertRecipients } from "./recipients";
import { type Alert, dispatchCheck, runMonitors, type RunSummary, type Secrets } from "./run";
import { SUPER_ROLE } from "@/lib/auth/kit-config";
import { audit } from "@/lib/admin/audit";
import type { AuthUser } from "@/lib/auth/dal";

// Server wiring for runMonitors: the real database, Redis lock, env secrets and
// Resend. Called by the cron route and the admin "Check now" / "Run all" actions.

const LOCK_KEY = "monitoring:lock";
/** Longer than one pass (8 concurrent checks of at most 10 s each), short enough that a crashed run frees the lock quickly. */
const LOCK_SECONDS = 240;

export function monitoringSecrets(): Secrets {
  const env = getEnv();
  return { vercelToken: env.VERCEL_API_TOKEN, githubToken: env.GITHUB_MONITOR_TOKEN };
}

/** Sealed in Redis (lib/neon/kept.ts) under one fixed key: no tag purge reaches it. */
const SNAPSHOT_KEY = `neon:${TAGS.monitors}`;
/** Longer than a billing period: on hold the snapshot is all the monitors have until the next one. */
const SNAPSHOT_TTL_SECONDS = 40 * 86_400;
const DAY_MS = 86_400_000;
/** Shorter than the 30 minutes between passes, so a Monitor that fails again later is mailed again. */
const HOLD_ALERT_CLAIM_SECONDS = 20 * 60;

/** Changes the snapshot that is there. Never throws: the next full pass writes it whole anyway. */
async function changeSnapshot(change: (saved: Snapshot) => Snapshot | null): Promise<void> {
  try {
    const saved = await readSealed<Snapshot>(SNAPSHOT_KEY);
    const next = saved && change(saved);
    if (next) await keepSealed(SNAPSHOT_KEY, next satisfies Snapshot, SNAPSHOT_TTL_SECONDS);
  } catch (error) {
    log.warn("monitor snapshot not changed", { error: String(error) });
  }
}

const without = (saved: Snapshot, gone: (monitor: RunnableMonitor) => boolean) =>
  saved.monitors.some(gone) ? { ...saved, monitors: saved.monitors.filter((monitor) => !gone(monitor)) } : null;

/** Takes one Monitor out of the snapshot, so a deleted, disabled or changed one is not checked or mailed about as it was. */
export const dropMonitorFromSnapshot = (id: string) => changeSnapshot((saved) => without(saved, (monitor) => monitor.id === id));

/** The same for every Monitor of a deleted Product. */
export const dropProductFromSnapshot = (slug: string) => changeSnapshot((saved) => without(saved, (monitor) => monitor.productSlug === slug));

/** A post scheduled between two full passes: the passes without the database must know when it is due. */
export async function notePostDue(post: { status: string; publishAt: Date | null }): Promise<void> {
  const due = post.status === "SCHEDULED" ? post.publishAt?.getTime() : undefined;
  if (due === undefined) return;
  await changeSnapshot((saved) => (saved.nextPostAt !== null && saved.nextPostAt <= due ? null : { ...saved, nextPostAt: due }));
}

/**
 * Saves what the passes without the database work from (./quiet.ts). The scheduled pass over every
 * Monitor writes it whole. A run from the admin only puts its results into the one that is there.
 */
async function keepSnapshot(monitors: RunnableMonitor[], scheduled: boolean, recipients: () => Promise<string[]>): Promise<void> {
  const at = Date.now();
  if (scheduled) {
    const [to, [nextPost]] = await Promise.all([recipients(), repos.posts.listUpcoming(new Date(at), new Date(at + 366 * DAY_MS), 1)]);
    const snapshot: Snapshot = { at, checkedAt: at, nextPostAt: nextPost?.publishAt?.getTime() ?? null, recipients: to, monitors };
    return keepSealed(SNAPSHOT_KEY, snapshot, SNAPSHOT_TTL_SECONDS);
  }
  const saved = await readSealed<Snapshot>(SNAPSHOT_KEY);
  if (!saved) return;
  const fresh = new Map(monitors.map((monitor) => [monitor.id, monitor]));
  const known = new Set(saved.monitors.map((monitor) => monitor.id));
  const merged = [...saved.monitors.map((monitor) => fresh.get(monitor.id) ?? monitor), ...monitors.filter((monitor) => !known.has(monitor.id))];
  await keepSealed(SNAPSHOT_KEY, { ...saved, monitors: merged } satisfies Snapshot, SNAPSHOT_TTL_SECONDS);
}

/** The production wiring of the scheduled pass. `full` is the pass that uses the database (app/api/cron/monitors/route.ts). */
export function monitorsPassDeps<T>(full: (carried?: Carried) => Promise<T>): PassDeps<T> {
  return {
    now: Date.now,
    resting: () => databaseResting("jobs"),
    onHold: () => databaseOnHold(),
    read: () => readSealed<Snapshot>(SNAPSHOT_KEY),
    write: (snapshot) => keepSealed(SNAPSHOT_KEY, snapshot, SNAPSHOT_TTL_SECONDS),
    check: (monitor) => dispatchCheck(monitor, monitoringSecrets()),
    full,
    home: () => ({
      // Never fresh: the first pass after the hold reads the database.
      at: 0,
      checkedAt: 0,
      nextPostAt: null,
      recipients: alertRecipients(getEnv().RESEND_RECIPIENT_EMAILS || [], []),
      monitors: [
        {
          id: "home",
          productId: "home",
          kind: "HTTP",
          name: "Home page",
          enabled: true,
          config: { url: siteOrigins()[0] },
          status: "UNKNOWN",
          consecutiveFailures: 0,
          lastCheckedAt: null,
          productName: "This site",
          productSlug: "home",
        },
      ],
    }),
    claim: (key) => kv.set(`monitoring:alert:${key}`, 1, { nx: true, ttlSeconds: HOLD_ALERT_CLAIM_SECONDS }),
    notify: sendAlert,
    onError: (error) => log.warn("monitors pass without the database: step failed", { error: String(error) }),
  };
}

/**
 * Each run takes a Redis lock. A second run that finds it held returns null.
 * `carried` comes from a quiet pass that saw a change: its Checks are used, not run again.
 */
export async function runMonitorsLocked(scope: RunScope, actor?: AuthUser, carried?: Carried): Promise<RunSummary | { skipped: true }> {
  const token = randomUUID();
  // Redis down: run anyway. The state write is compare-and-set, so an overlap stays correct.
  const locked = await kv.set(LOCK_KEY, token, { nx: true, ttlSeconds: LOCK_SECONDS }).catch(() => true);
  if (!locked) return { skipped: true };
  // Looked up once per run and only when there is an alert to send, not once per alert.
  let recipients: Promise<string[]> | undefined;
  const loadRecipients = () =>
    (recipients ??= repos.users
      .activeEmailsByRole(SUPER_ROLE)
      // A failed lookup must not drop the alert for the configured addresses.
      .catch((error: unknown) => {
        log.warn("developer alert recipients unavailable", { error: String(error) });
        return [] as string[];
      })
      .then((developers) => alertRecipients(getEnv().RESEND_RECIPIENT_EMAILS || [], developers)));
  try {
    return await runMonitors(scope, {
      repo: repos.monitors,
      audited: Boolean(actor),
      // A manual run (actor set) audits each Check in the same transaction as its state write.
      transact: (fn) =>
        withTx((tx) =>
          fn({
            ...tx.monitors,
            record: actor
              ? (monitor, result) =>
                  audit(
                    {
                      action: "monitoring.check",
                      actor,
                      entityType: "Monitor",
                      entityId: monitor.id,
                      before: null,
                      after: { ok: result.ok, message: result.message },
                      ip: null,
                      userAgent: null,
                    },
                    tx
                  ).then(() => undefined)
              : undefined,
          })
        ),
      secrets: monitoringSecrets(),
      runCheck: carried && (async (monitor, secrets) => carried.results.get(monitor.id) ?? dispatchCheck(monitor, secrets)),
      carried: carried?.states,
      keep: (monitors) =>
        keepSnapshot(monitors, !actor && !scope.monitorId && !scope.productId, loadRecipients).catch((error: unknown) =>
          log.warn("monitor snapshot not saved", { error: String(error) })
        ),
      notify: async (alert) => sendAlert(alert, await loadRecipients()),
      now: () => new Date(),
      onError: (error) => log.warn("monitor alert email failed", { error: String(error) }),
    });
  } finally {
    // Only the owner of the lock releases it. The TTL covers the get/del gap.
    if ((await kv.get<string>(LOCK_KEY).catch(() => null)) === token) await kv.del(LOCK_KEY).catch(() => {});
  }
}

/** Each alert goes to the configured addresses and every active developer user. */
async function sendAlert(alert: Alert, recipients: string[]): Promise<void> {
  if (recipients.length === 0) return;
  const template = monitorAlert({
    state: alert.transition,
    product: alert.productName,
    monitor: alert.monitorName,
    message: alert.message,
  });
  // One message carries at most MAX_RECIPIENTS addresses: send in batches, so nobody is dropped.
  let failed = false;
  for (let start = 0; start < recipients.length; start += MAX_RECIPIENTS) {
    const result = await sendEmail({
      to: recipients.slice(start, start + MAX_RECIPIENTS),
      subject: template.subject,
      html: template.html,
      text: template.text,
      // No monitoring category exists in the email kit; "security" is the closest operational class.
      category: "security",
    });
    if (!result.ok) failed = true;
  }
  if (failed) throw new Error("alert email not sent");
}
