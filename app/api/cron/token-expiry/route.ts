import { isValidCronSecret } from "@/lib/cron/auth";
import { tokenExpiryJob } from "@/lib/cron/token-expiry";
import { log } from "@/lib/log";

// Cron route: warn the owner before GITHUB_TOKEN expires (lib/cron/token-expiry.ts).
// Requires Authorization: Bearer CRON_SECRET, checked in constant time. Safe to run
// twice: each threshold is recorded once it is sent. Logs no token.

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }

  try {
    const result = await tokenExpiryJob();
    // A failed run answers 500 so the scheduler retries it; "nothing owed" is a success.
    return Response.json({ ok: result.ok, sent: result.sent, timestamp: new Date().toISOString() }, { status: result.ok ? 200 : 500 });
  } catch (err) {
    log.error("cron token-expiry: unexpected error", { error: String(err) });
    return new Response(null, { status: 500 });
  }
}

// QStash schedules call with POST by default (scripts/qstash-schedules.mjs).
export const POST = GET;
