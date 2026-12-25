import "server-only";

import { purgeRedisTag } from "@/lib/cache/cached";
import { kv } from "@/lib/cache/redis";
import { TAGS } from "@/lib/cache/tags";
import { siteAlert } from "@/lib/email/templates";
import { alertDevelopersOnce } from "@/lib/health/alert-once";

import type { NeonLevel, NeonUsage, UsageReport } from "./budget";
import { USAGE_KEY, forgetNeonState, readNeonState, type NeonState } from "./rest";

// Takes the usage report of the watchdog workflow. It is kept in Redis, so
// reading it never wakes the database, and measured against the limits on each
// read, so a changed limit counts at once.

const percent = (share: number) => `${Math.round(share * 100)}%`;

const EFFECT: Record<NeonLevel, string> = {
  normal: "Nothing changed on the site.",
  save: "The site saves early: the monitors check your services without the database and write to it about every two hours.",
  stop:
    "The site now works from saved copies and a queue, so everything stays on: the chatbot, the forms, feedback, the feeds, the monitors and every scheduled job. New messages and results are saved to the database about every two hours, and message emails still arrive at once. The admin uses the database directly, so close its tabs when you are done.",
};

/** Saves a usage report and mails developers once for each level in each billing period. */
export async function recordNeonUsage(usage: NeonUsage, now = Date.now()): Promise<NeonState> {
  // Kept a day past the period, for the settings screen.
  const ttlSeconds = Math.max(3600, Math.ceil((Date.parse(usage.periodEnd) - now) / 1000) + 86_400);
  await kv.set(USAGE_KEY, { usage, at: now } satisfies UsageReport, { ttlSeconds });
  forgetNeonState();
  const state = await readNeonState(now);
  const { level, used, storageFull } = state;
  if (level !== "stop") await purgeRedisTag(TAGS.neonRest).catch(() => undefined);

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
          "The limits are in the admin under Settings, Database limits.",
          "When compute time or data transfer reaches 100%, Neon stops the database until the period ends or the plan is upgraded.",
        ],
      }),
    );
  }
  return state;
}
