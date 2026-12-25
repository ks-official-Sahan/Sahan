import { z } from "zod";

import { isValidCronSecret } from "@/lib/cron/auth";
import { catchUp } from "@/lib/cron/catch-up";
import { claimLateRun, lastRun } from "@/lib/cron/route";
import { OVERDUE_MS, type CronJob } from "@/lib/cron/schedule";
import { isDbUnavailable } from "@/lib/data";
import { siteAlert } from "@/lib/email/templates";
import { alertDevelopersOnce } from "@/lib/health/alert-once";
import { log } from "@/lib/log";
import { neonUsageSchema } from "@/lib/neon/budget";
import { recordNeonUsage } from "@/lib/neon/level";
import { drainOutbox } from "@/lib/neon/outbox";
import { readNeonState } from "@/lib/neon/rest";

// Cron route: runs the jobs QStash missed (lib/cron/catch-up.ts) and takes the
// Neon usage report. Called by Vercel Cron once a day (vercel.json), by the
// watchdog workflow every hour, and by the Docker cron service every hour:
// none of them needs Upstash. Requires Authorization: Bearer CRON_SECRET,
// checked in constant time. When no job is late it reads Redis only.

// Vercel refuses the whole deployment above 60. `more` in the answer asks the caller to call again.
export const maxDuration = 60;

type Handler = (request: Request) => Promise<Response>;

// Loaded only when a job is late: together they pull in most of the server code.
const ROUTES: Record<CronJob, () => Promise<{ GET: Handler }>> = {
  monitors: () => import("../monitors/route"),
  "audit-prune": () => import("../audit-prune/route"),
  "sign-in-links": () => import("../sign-in-links/route"),
  backup: () => import("../backup/route"),
  "link-health": () => import("../link-health/route"),
  "token-expiry": () => import("../token-expiry/route"),
  "blog-topics": () => import("../blog-topics/route"),
  "draft-answers": () => import("../draft-answers/route"),
};

const bodySchema = z.object({ neon: neonUsageSchema.optional() });
const DAY_SECONDS = 86_400;

export async function POST(request: Request): Promise<Response> {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const text = await request.text();
  let body: z.infer<typeof bodySchema> = {};
  if (text) {
    try {
      body = bodySchema.parse(JSON.parse(text));
    } catch {
      return Response.json({ error: "Invalid body" }, { status: 400 });
    }
  }

  try {
    const state = body.neon ? await recordNeonUsage(body.neon) : { ...(await readNeonState()), back: false };
    const { level, hold } = state;
    const run = async (job: CronJob) => (await (await ROUTES[job]()).GET(request)).ok;
    if (hold) {
      // On hold the claim itself would wake the database, so nothing is asked (lib/neon/budget.ts, HOLD_AT).
      // The monitors need no database then, so a missed pass still runs, by its time in Redis alone.
      const at = await lastRun("monitors");
      const late = at === null || Date.now() - at > OVERDUE_MS.monitors;
      const ok = late && (await run("monitors").catch(() => false));
      return Response.json({ level, hold, ran: ok ? ["monitors"] : [], failed: late && !ok ? ["monitors"] : [], stopped: [], more: false });
    }
    const result = await catchUp({ now: Date.now, lastRun, claim: claimLateRun, run, drain: drainOutbox }, state.back);
    if (result.ran.length || result.failed.length) log.info("cron catch-up ran missed jobs", { ...result });
    // Without QStash (Docker) this route is the scheduler, so a late job is normal there.
    if (result.stopped.length && process.env.QSTASH_TOKEN) {
      await alertDevelopersOnce(
        "scheduler",
        DAY_SECONDS,
        siteAlert({
          title: "QStash missed scheduled jobs",
          lines: [
            `Late: ${result.stopped.join(", ")}.`,
            result.failed.length ? `The site tried them itself. Still failing: ${result.failed.join(", ")}.` : "The site runs them itself.",
            "Check the schedules, the message limit and the account in the Upstash console.",
          ],
        }),
      );
    }
    return Response.json({ level, ...result });
  } catch (error) {
    log.error("cron catch-up: failed", { error: String(error) });
    if (!isDbUnavailable(error)) return new Response(null, { status: 500 });
    await alertDevelopersOnce(
      "database-down",
      DAY_SECONDS,
      siteAlert({
        title: "The database is not answering",
        lines: [
          "Public pages, the chatbot and the forms keep working from saved copies, and what visitors send waits in the encrypted queue. The admin and sign-in need the database.",
          "Check the project in the Neon console. A used-up compute or transfer limit stops it until the next period or an upgrade.",
        ],
      }),
    );
    return Response.json({ database: "unavailable" }, { status: 503 });
  }
}

export const GET = POST;
