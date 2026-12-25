import "server-only";

import { randomUUID } from "node:crypto";

import { kv } from "@/lib/cache/redis";
import { repos, withTx } from "@/lib/data";
import type { RunScope } from "./run";
import { sendEmail } from "@/lib/email";
import { MAX_RECIPIENTS } from "@sahan-sac/email-kit/guards";
import { monitorAlert } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";

import { alertRecipients } from "./recipients";
import { type Alert, runMonitors, type RunSummary, type Secrets } from "./run";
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

/** Each run takes a Redis lock. A second run that finds it held returns null. */
export async function runMonitorsLocked(scope: RunScope, actor?: AuthUser): Promise<RunSummary | { skipped: true }> {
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
