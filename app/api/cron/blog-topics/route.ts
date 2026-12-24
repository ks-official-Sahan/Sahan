import { runDailySchedule } from "@/lib/blog/topics/schedule";
import { dailyDeps } from "@/lib/blog/topics/schedule-deps";
import { isValidCronSecret } from "@/lib/cron/auth";
import { log } from "@/lib/log";

// Cron route: the Topic queue's daily schedule (lib/blog/topics/schedule.ts).
// Requires Authorization: Bearer CRON_SECRET, checked in constant time. Safe to
// run twice: the database takes one start for each UTC day.

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }

  try {
    const result = await runDailySchedule(dailyDeps(new Date()));
    return Response.json(result, { status: result.ok ? 200 : 500 });
  } catch (err) {
    log.error("cron blog-topics: unexpected error", { error: String(err) });
    return new Response(null, { status: 500 });
  }
}

// QStash schedules call with POST by default (scripts/qstash-schedules.mjs).
export const POST = GET;
