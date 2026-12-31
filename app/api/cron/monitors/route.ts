import { fillKnowledgeOnce } from "@/lib/chatbot/knowledge/job";
import { cronRoute } from "@/lib/cron/route";
import { blogPublishJob } from "@/lib/cron/jobs";
import { monitorsPassDeps, runMonitorsLocked } from "@/lib/monitoring/deps";
import { monitorsPass, type Carried } from "@/lib/monitoring/quiet";
import { healthDeps } from "@/lib/health/deps";
import { runHealthPass, runMonitorsAndHealth } from "@/lib/health/run";
import { watchIntegrations } from "@/lib/health/watch";
import { alertDatabaseDown, watchDeps } from "@/lib/health/watch-deps";
import { isDbUnavailable } from "@/lib/data";
import { log } from "@/lib/log";
import { refreshSiteUrl } from "@/lib/site-url";

// Cron route: one monitoring pass over every enabled Monitor (lib/monitoring).
// Also publishes scheduled posts that are due (nothing else does so on a schedule),
// and rebuilds the pages when the site's active domain changed.
// Triggered every 30 minutes by an Upstash QStash schedule, not Vercel Cron
// (the Hobby plan allows daily only; see docs/admin.md). Requires
// Authorization: Bearer CRON_SECRET, checked in constant time. A pass that
// finds the lock held answers 200 { skipped: true }, so QStash does not retry it.
//
// On the Neon free plan most passes are quiet: they check the Monitors
// from a snapshot in Redis and leave the database asleep (lib/monitoring/quiet.ts).

export const maxDuration = 60;

/** After this long a pass that already ran its Checks leaves the health pass to the next one: the alert emails come first. */
const HEALTH_START_BUDGET_MS = 30_000;

export const GET = cronRoute("monitors", async (pass) => {
  const startedAt = Date.now();
  // The pass that uses the database. The monitors and the free provider and integration checks run side by side: neither waits for the other (#144).
  const full = async (carried?: Carried) => {
    const health = carried && Date.now() - startedAt > HEALTH_START_BUDGET_MS ? async () => null : () => runHealthPass(healthDeps());
    const [result] = await Promise.all([
      runMonitorsAndHealth(() => runMonitorsLocked({}, undefined, carried), health),
      // Until the chatbot's Knowledge was filled once, which is the first pass after its first deploy.
      fillKnowledgeOnce(),
      // Never throws. QStash does not retry this route, so a failed publish is tried once more here, then by the next run.
      blogPublishJob().then((result) => (result.error ? blogPublishJob() : result)),
    ]);
    return result;
  };
  try {
    // The domain check and the integration watch use Redis only, so they run on every pass, also while the database is down.
    const [monitored, , domain] = await Promise.allSettled([monitorsPass(monitorsPassDeps(full)), watchIntegrations(watchDeps()), refreshSiteUrl()]);
    if (monitored.status === "rejected") throw monitored.reason;
    if (domain.status === "rejected") throw domain.reason;
    const outcome = monitored.value;
    if (outcome.quiet) pass.quiet();
    return Response.json(outcome.result);
  } catch (err) {
    log.error("cron monitors: unexpected error", { error: String(err) });
    if (isDbUnavailable(err)) await alertDatabaseDown();
    return Response.json({ error: "monitor run failed" }, { status: 500 });
  }
});

export const POST = GET;
