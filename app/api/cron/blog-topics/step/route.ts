import { BUSY_RETRY_SECONDS, runScheduledStep, stepMessageSchema } from "@/lib/blog/topics/schedule";
import { stepDeps } from "@/lib/blog/topics/schedule-deps";
import { isValidCronSecret } from "@/lib/cron/auth";
import { restingAnswer } from "@/lib/cron/route";
import { log } from "@/lib/log";

// One step of a scheduled topic, sent by the daily job and by the step before it
// (lib/blog/topics/schedule.ts). Verified like every cron route, before the body
// is read. QStash repeats whatever is not a 2xx, so a finished, failed or removed
// topic answers 200.

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const message = stepMessageSchema.safeParse(await request.json().catch(() => null));
  if (!message.success) return new Response(null, { status: 400 });
  const resting = await restingAnswer();
  if (resting) return resting;

  try {
    const status = await runScheduledStep(message.data, stepDeps());
    if (status === "busy") return Response.json({ status }, { status: 503, headers: { "Retry-After": String(BUSY_RETRY_SECONDS) } });
    return Response.json({ status });
  } catch (err) {
    log.error("cron blog-topics step: unexpected error", { topicId: message.data.topicId, step: message.data.step, error: String(err) });
    return new Response(null, { status: 500 });
  }
}
