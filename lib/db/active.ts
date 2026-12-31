import { getRedis, REDIS_PREFIX } from "@/lib/cache/redis";
import { withTimeout } from "@/lib/cache/memory";

import { localDatabaseHost, schemaFromUrl } from "./url";

// Which of the two databases the site uses now. One Redis value says so, and
// the write fence (lib/standby/fence.ts) enforces it, so an old or lost value
// can never send a write to the wrong database.
// Design: docs/superpowers/specs/2026-12-31-standby-database-design.md

export type DatabaseName = "primary" | "backup";

export interface StandbyState {
  active: DatabaseName;
  /** When the active database last changed, in ms. 0 when it never did. */
  since: number;
  /** Set while a switch runs. */
  switching: { to: DatabaseName; at: number } | null;
  /** The last checked copy to the database that is not active. */
  copy: { at: number; rows: number } | null;
}

export const FIRST_STATE: StandbyState = { active: "primary", since: 0, switching: null, copy: null };

const STATE_KEY = `${REDIS_PREFIX}db:standby`;
const MEMO_MS = 15_000;
const REDIS_TIMEOUT_MS = 1_500;

export const otherDatabase = (name: DatabaseName): DatabaseName => (name === "primary" ? "backup" : "primary");

/**
 * True when both databases are set and belong together: the same schema, and
 * both on this machine or both remote, so a local test can never reach the
 * real standby.
 */
export function standbyConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const { DATABASE_URL: primary, BACKUP_DATABASE_URL: backup } = env;
  return Boolean(primary && backup) && schemaFromUrl(primary) === schemaFromUrl(backup) && localDatabaseHost(primary) === localDatabaseHost(backup);
}

/** The saved state. Throws when Redis does not answer: a switch must never guess. */
export async function readStandbyState(): Promise<StandbyState> {
  const redis = getRedis();
  if (!redis) throw new Error("The standby database needs Redis");
  return (await withTimeout(redis.get<StandbyState>(STATE_KEY), REDIS_TIMEOUT_MS, "standby")) ?? FIRST_STATE;
}

export async function saveStandbyState(state: StandbyState): Promise<void> {
  const redis = getRedis();
  if (!redis) throw new Error("The standby database needs Redis");
  await withTimeout(redis.set(STATE_KEY, state), REDIS_TIMEOUT_MS, "standby");
  noteActive(state.active);
}

let memo: { at: number; name: DatabaseName } | null = null;
let pending: Promise<DatabaseName> | null = null;

/** Records what this server just learned, from a switch or a refused write. */
export function noteActive(name: DatabaseName, now = Date.now()): void {
  memo = { at: now, name };
}

/** The database to use now. Keeps the last answer while Redis is away. */
export async function activeDatabase(now = Date.now()): Promise<DatabaseName> {
  if (!standbyConfigured() || !getRedis()) return "primary";
  if (memo && now - memo.at < MEMO_MS) return memo.name;
  // shortcut: a new server that starts while Redis is away uses the primary; its writes are still fenced.
  pending ??= readStandbyState()
    .then((state) => state.active, () => memo?.name ?? "primary")
    .then((name) => {
      noteActive(name);
      return name;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
