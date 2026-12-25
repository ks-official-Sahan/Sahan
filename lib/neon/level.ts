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

/** What a report says about the one before it. */
interface Seen {
  level: NeonLevel;
  hold: boolean;
  /** Null when there was no report. */
  periodStart: string | null;
}

/**
 * True when the database may be used freely again: a new billing period began, or the level
 * came down to "normal" (the limits were raised). The write queue is then saved at once.
 */
export function backToNormal(before: Seen, after: Seen): boolean {
  if (after.level !== "normal" || after.hold || before.periodStart === null) return false;
  return before.level !== "normal" || before.hold || before.periodStart !== after.periodStart;
}

/**
 * Saves a usage report and mails developers once for each level in each billing period,
 * and once when the hold starts. `back` asks the caller to save the write queue now.
 */
export async function recordNeonUsage(usage: NeonUsage, now = Date.now()): Promise<NeonState & { back: boolean }> {
  // Read before the new report replaces it. An old period reads as "normal", so its start is compared too.
  const before = await readNeonState(now);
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
  if (state.hold) {
    await alertDevelopersOnce(
      `neon:${usage.periodStart}:hold`,
      40 * 86_400,
      siteAlert({
        title: "Neon free plan: 95% used, scheduled database work is paused",
        lines: [
          `Compute time: ${percent(used.compute)}. Data transfer: ${percent(used.transfer)}.`,
          "The last 5% is kept for you and the admin. Until it lifts, the scheduled jobs do not run (backup, cleanup, link checks, blog topics and scheduled posts), and new messages and results wait in the encrypted queue.",
          "The site stays on from its saved copies. The monitors still check your services and mail you when one goes down or comes back.",
          `It lifts by itself when the next period starts on ${usage.periodEnd.slice(0, 10)}, or at once when you switch that limit off in the admin under Settings, Database limits (after a plan upgrade). What waited is saved then.`,
        ],
      }),
    );
  }
  const seen = (from: NeonState): Seen => ({ level: from.level, hold: from.hold, periodStart: from.report?.usage.periodStart ?? null });
  return { ...state, back: backToNormal(seen(before), seen(state)) };
}
