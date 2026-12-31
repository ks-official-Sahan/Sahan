import { cronRoute } from "@/lib/cron/route";
import { runStandby } from "@/lib/standby/run";

// Cron route: keeps the standby database a checked copy, and moves the site to
// it or back when a database runs out of compute hours (lib/standby). Called
// daily by QStash and every hour by the watchdog workflow; most calls read two
// Redis values and end. Requires Authorization: Bearer CRON_SECRET.

export const maxDuration = 60;

export const GET = cronRoute("standby", async (pass) => {
  const { step, state, tables, rows } = await runStandby();
  // Anything but a finished copy or switch left the site's database as it was, asleep or not.
  if (step !== "copy" && step !== "switch") pass.quiet();
  return Response.json({ step, active: state?.active ?? "primary", tables, rows }, { status: step === "failed" ? 500 : 200 });
});
