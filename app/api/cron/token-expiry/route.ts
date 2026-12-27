import { cronRoute } from "@/lib/cron/route";
import { tokenExpiryJob } from "@/lib/cron/token-expiry";
import { log } from "@/lib/log";
import { kick } from "@/lib/media/move/steps";
import { measureDaily } from "@/lib/media/usage/deps";

// Cron route: warn the owner before GITHUB_TOKEN expires (lib/cron/token-expiry.ts),
// then measure the Media accounts (lib/media/usage/measure.ts) in the time that is
// left: this is the shortest daily job, so measuring needs no schedule of its own.
// Last it asks for the daily sweep of the file moves (lib/media/move/steps.ts).
// Requires Authorization: Bearer CRON_SECRET, checked in constant time. Safe to run
// twice: each threshold is recorded once it is sent, and an account measured a
// moment ago is not asked again. Logs no token.

export const maxDuration = 60;

/** No request to a media service starts later than this. The last one may take 30 s more. */
const MEASURE_UNTIL_MS = 22_000;

export const GET = cronRoute("token-expiry", async () => {
  const startedAt = Date.now();
  try {
    const result = await tokenExpiryJob();
    // Never throws, and never decides the answer: an account that failed keeps its last figures and the reason.
    const media = await measureDaily(startedAt + MEASURE_UNTIL_MS);
    // Moves that stopped, and old copies whose time is up. Never throws.
    await kick({});
    // A failed run answers 500 so the scheduler retries it; "nothing owed" is a success.
    return Response.json({ ok: result.ok, sent: result.sent, media, timestamp: new Date().toISOString() }, { status: result.ok ? 200 : 500 });
  } catch (err) {
    log.error("cron token-expiry: unexpected error", { error: String(err) });
    return new Response(null, { status: 500 });
  }
});

// QStash schedules call with POST by default (scripts/qstash-schedules.mjs).
export const POST = GET;
