import { cronRoute } from "@/lib/cron/route";
import { signInLinkRenewJob } from "@/lib/cron/sign-in-links";
import { log } from "@/lib/log";

// Cron route: email a fresh sign-in link to each active account whose last
// one is about to expire (lib/cron/sign-in-links.ts). Triggered daily by
// QStash (scripts/qstash-schedules.mjs). Requires Authorization: Bearer
// CRON_SECRET, checked in constant time. Safe to run twice: each account is
// claimed before its email goes out. Logs counts only.

export const maxDuration = 60;

export const GET = cronRoute("sign-in-links", async () => {
  try {
    const result = await signInLinkRenewJob();
    // The job logged the cause. QStash retries a 500, and a second run is safe.
    if (result.error) return new Response(null, { status: 500 });
    return Response.json({ sent: result.sent, failed: result.failed, timestamp: new Date().toISOString() });
  } catch (err) {
    log.error("cron sign-in-links: unexpected error", { error: String(err) });
    return new Response(null, { status: 500 });
  }
});

// QStash schedules call with POST by default (scripts/qstash-schedules.mjs).
export const POST = GET;
