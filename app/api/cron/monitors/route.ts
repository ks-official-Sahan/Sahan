import { fillKnowledgeOnce } from "@/lib/chatbot/knowledge/job";
import { isValidCronSecret } from "@/lib/cron/auth";
import { blogPublishJob } from "@/lib/cron/jobs";
import { runMonitorsLocked } from "@/lib/monitoring/deps";
import { healthDeps } from "@/lib/health/deps";
import { runHealthPass, runMonitorsAndHealth } from "@/lib/health/run";
import { log } from "@/lib/log";
import { refreshSiteUrl } from "@/lib/site-url";

// Cron route: one monitoring pass over every enabled Monitor (lib/monitoring).
// Also publishes scheduled posts that are due (nothing else does so on a schedule),
// and rebuilds the pages when the site's active domain changed.
// Triggered every 30 minutes by an Upstash QStash schedule, not Vercel Cron
// (the Hobby plan allows daily only; see docs/admin.md). Requires
// Authorization: Bearer CRON_SECRET, checked in constant time. A pass that
// finds the lock held answers 200 { skipped: true }, so QStash does not retry it.

export const maxDuration = 60;

async function run(request: Request): Promise<Response> {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  try {
    // The monitors and the free provider and integration checks run side by side: neither waits for the other (#144).
    const [result] = await Promise.all([
      runMonitorsAndHealth(() => runMonitorsLocked({}), () => runHealthPass(healthDeps())),
      // Until the chatbot's Knowledge was filled once, which is the first pass after its first deploy.
      fillKnowledgeOnce(),
      // Never throws. QStash does not retry this route, so a failed publish is tried once more here, then by the next run.
      blogPublishJob().then((result) => (result.error ? blogPublishJob() : result)),
      refreshSiteUrl(),
    ]);
    return Response.json(result);
  } catch (err) {
    log.error("cron monitors: unexpected error", { error: String(err) });
    return Response.json({ error: "monitor run failed" }, { status: 500 });
  }
}

export function GET(request: Request) {
  return run(request);
}

export function POST(request: Request) {
  return run(request);
}
