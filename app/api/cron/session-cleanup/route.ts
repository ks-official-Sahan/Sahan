import { isValidCronSecret } from "@/lib/cron/auth";
import { sessionCleanupJob } from "@/lib/cron/jobs";
import { drainAfter, holdAnswer } from "@/lib/cron/route";
import { log } from "@/lib/log";

// Cron route: delete expired and revoked sessions and expired tokens past a
// grace period. The daily audit-prune job runs the same cleanup, so this route has no
// schedule of its own. Requires Authorization: Bearer CRON_SECRET, checked in
// constant time. Idempotent and logs counts only. Design:
// docs/plan/admin-cms-adr.md, Step 16.

export async function GET(request: Request) {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const startedAt = Date.now();
  const resting = await holdAnswer();
  if (resting) return resting;

  try {
    const result = await sessionCleanupJob();
    // The job logged the cause. QStash retries a 500, and a second run is safe.
    if (result.error) return new Response(null, { status: 500 });
    // The database is awake now, so the write queue is saved with it.
    await drainAfter(startedAt);
    return Response.json({ deleted: result.deleted, timestamp: new Date().toISOString() });
  } catch (err) {
    log.error("cron session-cleanup: unexpected error", { error: String(err) });
    return new Response(null, { status: 500 });
  }
}

// GET or POST, like the other cron routes.
export const POST = GET;
