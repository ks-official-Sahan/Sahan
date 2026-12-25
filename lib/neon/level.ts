import "server-only";

import { kv } from "@/lib/cache/redis";
import { siteAlert } from "@/lib/email/templates";
import { alertDevelopersOnce } from "@/lib/health/alert-once";

import { LEVEL_KEY, forgetNeonLevel } from "./rest";
import { neonBudget, type NeonBudget, type NeonLevel, type NeonUsage } from "./budget";

// The Neon budget level the site acts on, kept in Redis so reading it never
// wakes the database.

/** Without a new report the level lapses, so a stopped workflow cannot hold jobs back for long. */
const LEVEL_TTL_SECONDS = 2 * 86_400;

const percent = (share: number) => `${Math.round(share * 100)}%`;

const EFFECT: Record<NeonLevel, string> = {
  normal: "Nothing was slowed down.",
  save: "Monitors now run every two hours instead of every 30 minutes.",
  stop:
    "The site stopped using the database until the period ends. Pages show their saved copies, the contact form reaches you by email only, and the chatbot shows the contact options. Feedback, monitors and scheduled jobs wait; the backup runs once a week. The admin still works and uses what is left, so close its tabs when you are done.",
};

/** Saves the level for a usage report and mails developers once for each level in each billing period. */
export async function recordNeonUsage(usage: NeonUsage, now = Date.now()): Promise<NeonBudget> {
  const budget = neonBudget(usage, now);
  const { level, used } = budget;
  // A new period starts from zero, so the level never outlives the one it was measured in.
  const left = Math.max(60, Math.ceil((Date.parse(usage.periodEnd) - now) / 1000));
  // Usage only grows within a period, so "stop" holds to its end even when the reports stop.
  await kv.set(LEVEL_KEY, level, { ttlSeconds: level === "stop" ? left : Math.min(LEVEL_TTL_SECONDS, left) });
  forgetNeonLevel();

  const storageFull = used.storage >= 0.9;
  if (level !== "normal" || storageFull) {
    await alertDevelopersOnce(
      `neon:${usage.periodStart}:${level}:${storageFull ? "storage" : ""}`,
      40 * 86_400,
      siteAlert({
        title: `Neon free plan: ${percent(Math.max(used.compute, used.transfer, used.storage))} used`,
        lines: [
          `Compute time: ${percent(used.compute)}. Data transfer: ${percent(used.transfer)}. Storage: ${percent(used.storage)}.`,
          `The period ends on ${usage.periodEnd.slice(0, 10)}.`,
          EFFECT[level],
          "When compute time or data transfer reaches 100%, Neon stops the database until the period ends or the plan is upgraded.",
        ],
      }),
    );
  }
  return budget;
}
