import "server-only";

import { kv, kvBackend } from "@/lib/cache/redis";
import { activeDatabase, type DatabaseName } from "@/lib/db/active";
import { isBuildPhase } from "@/lib/db/state";
import { readKvSetting } from "@/lib/settings/kv";
import { getSettingDefault, type FallbackArea } from "@/lib/settings/schema";

import { neonBudget, type NeonBudget, type UsageReport } from "./budget";

// Whether a part of the site uses its fallback now, to protect the Neon free
// plan. Nothing is refused while it does: writes go to an encrypted queue
// (./outbox.ts) and reads to saved copies (./kept.ts). The admin never asks,
// so the owner always works on the database itself.
// Imports only Redis and the settings mirror, so any module can use it.

export const USAGE_KEY = "neon:usage";
/** Each database is its own Neon project, with its own limits and report. */
export const usageKey = (name: DatabaseName) => (name === "primary" ? USAGE_KEY : `${USAGE_KEY}:backup`);
const MEMO_MS = 60_000;

/** NEON_BUDGET=off ignores every limit, for a project on a paid Neon plan. */
export const budgetOff = () => process.env.NEON_BUDGET?.trim().toLowerCase() === "off";

export interface NeonState extends NeonBudget {
  /** Null until the workflow has reported once. */
  report: UsageReport | null;
  fallbacks: Record<FallbackArea, boolean>;
}

/** The newest report of the database in use, or of `name`, against the limits in force now. An unreadable report counts as none. */
export async function readNeonState(now = Date.now(), name?: DatabaseName): Promise<NeonState> {
  const key = usageKey(name ?? (await activeDatabase(now)));
  const [report, saved] = await Promise.all([kv.get<UsageReport>(key).catch(() => null), readKvSetting("database.limits", now)]);
  const limits = saved ?? getSettingDefault("database.limits");
  const budget: NeonBudget = report ? neonBudget(report, limits, now) : { level: "normal", used: { compute: 0, transfer: 0, storage: 0 }, storageFull: false, hold: false };
  return { ...budget, level: budgetOff() ? "normal" : budget.level, hold: !budgetOff() && budget.hold, report, fallbacks: limits.fallbacks };
}

/** One database's usage for the standby decision (lib/standby/decide.ts). Null before its first report. */
export async function readUsage(name: DatabaseName, now = Date.now()): Promise<{ budget: NeonBudget; at: number } | null> {
  const state = await readNeonState(now, name);
  return state.report && { budget: state, at: state.report.at };
}

let memo: { at: number; state: NeonState } | null = null;

/**
 * True while `area` must use its fallback. The scheduled jobs start at "save",
 * everything a visitor or another machine starts at "stop". Asks Redis once a
 * minute; never during a build, which the owner starts.
 */
export async function databaseResting(area: FallbackArea, now = Date.now()): Promise<boolean> {
  if (isBuildPhase()) return false;
  if (!memo || now - memo.at >= MEMO_MS) memo = { at: now, state: await readNeonState(now) };
  const { level, fallbacks } = memo.state;
  if (!fallbacks[area]) return false;
  // Other sites call the feed about hourly, day and night, and each call woke the database for five minutes.
  // Only with a shared Redis: on another instance's memory a removed key would live on.
  if (area === "feeds" && !budgetOff() && kvBackend() === "upstash") return true;
  return level === "stop" || (area === "jobs" && level === "save");
}

/** True when the monitors leave the database asleep between their two-hourly full passes: on Neon Free, unless switched off. */
export async function monitorsSpareDatabase(now = Date.now()): Promise<boolean> {
  if (budgetOff()) return false;
  if (!memo || now - memo.at >= MEMO_MS) memo = { at: now, state: await readNeonState(now) };
  return memo.state.fallbacks.jobs;
}

/** True while the last reserve is kept for the owner (budget.ts, HOLD_AT): scheduled database work waits. */
export async function databaseOnHold(now = Date.now()): Promise<boolean> {
  if (!memo || now - memo.at >= MEMO_MS) memo = { at: now, state: await readNeonState(now) };
  return memo.state.hold;
}

/** Drops this instance's answer after a new report or a changed limit. */
export function forgetNeonState(): void {
  memo = null;
}
