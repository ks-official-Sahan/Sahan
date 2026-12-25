import "server-only";

import { kv } from "@/lib/cache/redis";
import { isBuildPhase } from "@/lib/db/state";

import type { NeonLevel } from "./budget";

// Whether the site stopped using the database to protect the Neon free plan
// (level "stop", lib/neon/budget.ts). Every path a visitor or a machine can
// start asks here first; the admin does not, so the owner is never locked out.
// Imports only Redis, so any module can use it.

export const LEVEL_KEY = "neon:level";
const MEMO_MS = 60_000;

/** NEON_BUDGET=off ignores the level, for a project on a paid Neon plan. */
const budgetOff = () => process.env.NEON_BUDGET?.trim().toLowerCase() === "off";

export async function readNeonLevel(): Promise<NeonLevel> {
  if (budgetOff()) return "normal";
  const level = await kv.get<string>(LEVEL_KEY).catch(() => null);
  return level === "save" || level === "stop" ? level : "normal";
}

let memo: { at: number; resting: boolean } | null = null;

/** True while visitors and jobs must leave the database alone. Asks Redis once a minute; never during a build, which the owner starts. */
export async function databaseResting(now = Date.now()): Promise<boolean> {
  if (isBuildPhase()) return false;
  if (!memo || now - memo.at >= MEMO_MS) memo = { at: now, resting: (await readNeonLevel()) === "stop" };
  return memo.resting;
}

/** Drops this instance's answer after the level changed. */
export function forgetNeonLevel(): void {
  memo = null;
}

/** Thrown by a public read that has no saved copy. isDbUnavailable() knows its code, so callers answer as in an outage. */
export class DatabaseResting extends Error {
  readonly code = "DB_RESTING";
  constructor() {
    super("The database rests until the Neon period ends");
  }
}

/** For the public routes that cannot work without the database. */
export const RETRY_LATER = { "Retry-After": "86400" } as const;
