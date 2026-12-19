import { isValidCronSecret } from "@/lib/cron/auth";
import { invalidate } from "@/lib/cache/invalidate";
import { forCollection } from "@/lib/cache/plan";
import { linkHealthJob } from "@/lib/cron/link-health";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { runHttpCheck } from "@/lib/monitoring/runners";
import { siteOrigins } from "@/lib/site-url";

// Cron route: check every published project's public links once a day, so a
// dead site loses its button and a live mirror takes its place
// (lib/cron/link-health.ts). Requires Authorization: Bearer CRON_SECRET,
// checked in constant time. Checks go through the monitoring SSRF guard.

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }

  try {
    const result = await linkHealthJob({
      repo: repos.projects,
      check: (url) => runHttpCheck({ url }),
      origins: siteOrigins(),
    });
    if (result.changed > 0) await invalidate(forCollection("projects"));
    return Response.json({ ...result, timestamp: new Date().toISOString() });
  } catch (err) {
    log.error("cron link-health: unexpected error", { error: String(err) });
    return new Response(null, { status: 500 });
  }
}

// QStash schedules call with POST by default (scripts/qstash-schedules.mjs).
export const POST = GET;
