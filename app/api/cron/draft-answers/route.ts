import { isValidCronSecret } from "@/lib/cron/auth";
import { draftAnswersJob } from "@/lib/cron/draft-answers";
import { log } from "@/lib/log";

// Cron route: weekly Draft answers from unanswered and badly rated questions (lib/cron/draft-answers.ts).
// Requires Authorization: Bearer CRON_SECRET, checked in constant time. Safe to run
// twice: each question is used once. Answers with counts only, never a question.

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }

  try {
    const result = await draftAnswersJob();
    // A failed run answers 500 so the scheduler retries it; switched off is a success.
    return Response.json({ ok: result.ok, created: result.created ?? 0, returned: result.returned ?? 0, timestamp: new Date().toISOString() }, { status: result.ok ? 200 : 500 });
  } catch (err) {
    log.error("cron draft-answers: unexpected error", { error: String(err) });
    return new Response(null, { status: 500 });
  }
}

// QStash schedules call with POST by default (scripts/qstash-schedules.mjs).
export const POST = GET;
