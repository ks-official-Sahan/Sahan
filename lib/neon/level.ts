import "server-only";

import { purgeRedisTag } from "@/lib/cache/cached";
import { kv } from "@/lib/cache/redis";
import { TAGS } from "@/lib/cache/tags";
import { siteAlert } from "@/lib/email/templates";
import { alertDevelopersOnce } from "@/lib/health/alert-once";

import type { NeonLevel, NeonUsage, UsageReport } from "./budget";
import { activeDatabase, otherDatabase } from "@/lib/db/active";
import { forgetNeonState, readNeonState, type NeonState, usageKey } from "./rest";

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

/** Kept a day past the period, for the settings screen. */
const save = (key: string, usage: NeonUsage, now: number) =>
  kv.set(key, { usage, at: now } satisfies UsageReport, { ttlSeconds: Math.max(3600, Math.ceil((Date.parse(usage.periodEnd) - now) / 1000) + 86_400) });

/** The report of the database the site does not use now: only the standby decision reads it. */
export async function recordStandbyUsage(usage: NeonUsage, now = Date.now()): Promise<void> {
  const name = otherDatabase(await activeDatabase(now));
  await save(usageKey(name), usage, now);
  // The primary's own limit was already mailed while it was in use. A standby without room is news: no switch can happen.
  if (name === "backup" && (await readNeonState(now, name)).hold) {
    await alertDevelopersOnce(
      `neon:backup:${usage.periodStart}:no-room`,
      40 * 86_400,
      siteAlert({
        title: "The standby database has no room left this period",
        lines: ["It used 95% of its own Neon free plan, so the site cannot switch to it.", `Its period ends on ${usage.periodEnd.slice(0, 10)}.`],
      }),
    );
  }
}

/**
 * Saves a usage report of the database in use and mails developers once for each level in each billing period,
 * and once when the hold starts. `back` asks the caller to save the write queue now.
 */
export async function recordNeonUsage(usage: NeonUsage, now = Date.now()): Promise<NeonState & { back: boolean }> {
  // Read before the new report replaces it. An old period reads as "normal", so its start is compared too.
  const before = await readNeonState(now);
  const name = await activeDatabase(now);
  await save(usageKey(name), usage, now);
  forgetNeonState();
  const state = await readNeonState(now);
  const { level, used, storageFull } = state;
  // Each database has its own limits, so each gets its own emails.
  const about = name === "primary" ? "neon" : "neon:backup";
  const plan = name === "primary" ? "Neon free plan" : "Neon free plan (standby database)";
  if (level !== "stop") await purgeRedisTag(TAGS.neonRest).catch(() => undefined);

  if (level !== "normal" || storageFull) {
    await alertDevelopersOnce(
      `${about}:${usage.periodStart}:${level}:${storageFull ? "storage" : ""}`,
      40 * 86_400,
      siteAlert({
        title: `${plan}: ${percent(Math.max(used.compute, used.transfer, used.storage))} used`,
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
      `${about}:${usage.periodStart}:hold`,
      40 * 86_400,
      siteAlert({
        title: `${plan}: 95% used, the database is used as little as possible`,
        lines: [
          `Compute time: ${percent(used.compute)}. Data transfer: ${percent(used.transfer)}.`,
          "Nothing is switched off. The daily jobs still run, and each one saves the new messages and results that waited in the encrypted queue, so those reach the admin within a day. A scheduled post is published when it is due.",
          "The monitors still check your services every 30 minutes and mail you when one goes down or comes back. They record it in the database once a day. The last 5% is kept for you and the admin: keep admin pages open only as long as you need them.",
          `It lifts by itself when the next period starts on ${usage.periodEnd.slice(0, 10)}, or at once when you switch that limit off in the admin under Settings, Database limits (after a plan upgrade).`,
        ],
      }),
    );
  }
  const seen = (from: NeonState): Seen => ({ level: from.level, hold: from.hold, periodStart: from.report?.usage.periodStart ?? null });
  return { ...state, back: backToNormal(seen(before), seen(state)) };
}
