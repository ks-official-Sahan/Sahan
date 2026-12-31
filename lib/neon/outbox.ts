import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";

import { getRedis, kv, kvBackend, REDIS_PREFIX } from "@/lib/cache/redis";
import { withTimeout } from "@/lib/cache/memory";
import { isDbUnavailable, repos, withTx, type Repos } from "@/lib/data";
import { siteAlert } from "@/lib/email/templates";
import { getEnv } from "@/lib/env";
import { alertDevelopersOnce } from "@/lib/health/alert-once";
import { log } from "@/lib/log";
import type { FallbackArea } from "@/lib/settings/schema";

import { databaseResting } from "./rest";
import { seal, unseal } from "./seal";

// The write queue that stands in for the database while it rests or does not
// answer. An item is a list of repository calls that commit together. It is
// encrypted, kept in a Redis list, and applied in order by drainOutbox(),
// which every full monitors pass and daily job runs (on hold: the daily jobs, so within a day).
//
// Exactly once: the transaction that applies an item also writes the item's id
// to a health_state row, so a run that died after the commit is seen by the
// next one, which only removes the item.

/** One repository write: [repository, method, ...arguments]. */
export type Write = {
  [R in keyof Repos]: {
    [M in keyof Repos[R]]: Repos[R][M] extends (...args: infer A) => unknown ? [repo: R, method: M, ...args: A] : never;
  }[keyof Repos[R]];
}[keyof Repos];

export interface OutboxItem {
  id: string;
  at: Date;
  writes: Write[];
}

const LIST = `${REDIS_PREFIX}neon:outbox`;
const FAILED = `${REDIS_PREFIX}neon:outbox:failed`;
const LOCK = "neon:outbox:lock";
const FAILED_TTL_SECONDS = 30 * 86_400;
/** Longer than a function may run (60 s), so a second run never starts while one is working. */
const LOCK_TTL_SECONDS = 120;
const REDIS_TIMEOUT_MS = 2_000;
const BATCH = 50;
/** The queue is emptied early at every multiple of this, so a rush of visitors cannot fill Redis. */
const DRAIN_AT = 500;

/** The list operations the queue needs, so a test can use an array. */
export interface OutboxStore {
  push(value: string): Promise<number>;
  read(count: number): Promise<string[]>;
  remove(value: string): Promise<void>;
  /** Moves an item that cannot be saved out of the way. */
  setAside(value: string): Promise<void>;
}

function redisStore(): OutboxStore | null {
  const redis = getRedis();
  if (!redis) return null;
  const limited = <T>(work: Promise<T>) => withTimeout(work, REDIS_TIMEOUT_MS, "outbox");
  return {
    push: (value) => limited(redis.rpush(LIST, value)),
    read: (count) => limited(redis.lrange<string>(LIST, 0, count - 1)),
    remove: async (value) => void (await limited(redis.lrem(LIST, 1, value))),
    setAside: async (value) => {
      await limited(redis.multi().rpush(FAILED, value).expire(FAILED, FAILED_TTL_SECONDS).lrem(LIST, 1, value).exec());
    },
  };
}

type Methods = Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>;

async function run(target: Repos, writes: readonly Write[]): Promise<unknown[]> {
  const results: unknown[] = [];
  for (const [repo, method, ...args] of writes) results.push(await (target as unknown as Methods)[repo][method as string](...args));
  return results;
}

/** Puts the writes in the queue. False when there is no queue to take them. */
export async function enqueue(writes: Write[]): Promise<boolean> {
  const store = redisStore();
  const master = getEnv().INTERNAL_SIGNING_SECRET;
  if (!store || !master) return false;
  let length: number;
  try {
    length = await store.push(seal({ id: randomUUID(), at: new Date(), writes } satisfies OutboxItem, master));
  } catch (error) {
    log.warn("database queue: write not queued", { error: String(error) });
    return false;
  }
  // Apart from the push: the item is queued by now, and "false" would have the caller write it a second time.
  try {
    if (length % DRAIN_AT === 0) after(() => drainOutbox());
  } catch {
    // Outside a request there is nothing to run it after; the next scheduled run empties the queue.
  }
  return true;
}

/** Saves the writes in one transaction: their results, or null when they were queued. */
export type Save = (...writes: Write[]) => Promise<unknown[] | null>;

/**
 * The writer for one request or job. It uses the database, or the queue while
 * `area` rests or the database does not answer. Once something was queued the
 * rest of the request is queued too, so a later write never runs before the
 * row it changes exists. Without Redis everything goes to the database.
 * `check` sees the results of a save of several writes before it commits, and
 * undoes it by throwing. A queued save is never checked: the queue has nobody to refuse.
 */
export function saver(area: FallbackArea, check?: (results: unknown[]) => void): Save {
  let queued: Promise<boolean> | null = null;
  return async (...writes) => {
    queued ??= databaseResting(area);
    if ((await queued) && (await enqueue(writes))) return null;
    try {
      if (writes.length === 1) return await run(repos, writes);
      return await withTx(async (tx) => {
        const results = await run(tx, writes);
        check?.(results);
        return results;
      });
    } catch (error) {
      if (!isDbUnavailable(error) || !(await enqueue(writes))) throw error;
      queued = Promise.resolve(true);
      return null;
    }
  };
}

/** Applies one item with its marker. False when an earlier run had already saved it. */
export function applyItem(item: OutboxItem): Promise<boolean> {
  return withTx(async (tx) => {
    const done = await tx.healthState.step("neon:outbox", new Date(), (prev) => ({
      next: { consecutiveFailures: 0, alertState: item.id, lastError: null },
      result: prev.alertState === item.id,
    }));
    if (!done) await run(tx, item.writes);
    return !done;
  });
}

export interface DrainDeps {
  store: OutboxStore;
  open(value: string): OutboxItem;
  apply(item: OutboxItem): Promise<boolean>;
  now(): number;
}

export interface DrainResult {
  saved: number;
  /** What was set aside, as repository.method names. */
  setAside: string[];
  /** The database did not answer; everything left stays queued. */
  unavailable: boolean;
}

/** Applies items in order until the list is empty, the time is up, or the database stops answering. */
export async function drain({ store, open, apply, now }: DrainDeps, budgetMs: number): Promise<DrainResult> {
  const result: DrainResult = { saved: 0, setAside: [], unavailable: false };
  const stopAt = now() + budgetMs;
  while (now() < stopAt) {
    const values = await store.read(BATCH);
    if (values.length === 0) return result;
    for (const value of values) {
      if (now() >= stopAt) return result;
      let what = "unreadable item";
      let applied = false;
      try {
        const item = open(value);
        what = item.writes.map(([repo, method]) => `${repo}.${String(method)}`).join(", ");
        if (await apply(item)) result.saved += 1;
        applied = true;
        await store.remove(value);
      } catch (error) {
        // Saved but still in the list: Redis did not take the removal. The item stays first, so the next
        // run finds its marker and only removes it. Set aside, a later retry would save it a second time.
        if (applied) throw error;
        if (isDbUnavailable(error)) return { ...result, unavailable: true };
        // One bad item must not hold up the others.
        log.error("database queue: item set aside", { what, error: String(error) });
        await store.setAside(value);
        result.setAside.push(what);
      }
    }
  }
  return result;
}

/** Saves the queue to the database. Never throws; a second run at the same time does nothing. */
export async function drainOutbox(budgetMs = 20_000): Promise<DrainResult | null> {
  const store = redisStore();
  const master = getEnv().INTERNAL_SIGNING_SECRET;
  if (!store || !master) return null;
  try {
    // Asked before the lock: the queue is empty nearly always.
    if ((await store.read(1)).length === 0) return { saved: 0, setAside: [], unavailable: false };
    if (!(await kv.set(LOCK, 1, { nx: true, ttlSeconds: LOCK_TTL_SECONDS }))) return null;
    try {
      // A lock taken in this instance's memory keeps no other instance out.
      if (kvBackend() === "upstash-degraded") return null;
      const result = await drain({ store, open: (value) => unseal<OutboxItem>(value, master), apply: applyItem, now: Date.now }, budgetMs);
      if (result.saved) log.info("database queue saved", { saved: result.saved });
      if (result.setAside.length) {
        await alertDevelopersOnce(
          "outbox-set-aside",
          86_400,
          siteAlert({
            title: "Some queued changes were not saved",
            lines: [
              `${result.setAside.length} could not be saved to the database: ${[...new Set(result.setAside)].slice(0, 5).join("; ")}.`,
              "They are kept for 30 days. Settings, Database limits, can try them again.",
            ],
          }),
        );
      }
      return result;
    } finally {
      await kv.del(LOCK).catch(() => 0);
    }
  } catch (error) {
    log.warn("database queue: not saved this time", { error: String(error) });
    return null;
  }
}

/** For the settings screen: how many items wait, and how many were set aside. Null without Redis or an answer. */
export async function outboxSizes(): Promise<{ waiting: number; setAside: number } | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const [waiting, setAside] = await withTimeout(Promise.all([redis.llen(LIST), redis.llen(FAILED)]), REDIS_TIMEOUT_MS, "outbox");
    return { waiting, setAside };
  } catch {
    return null;
  }
}

/** Puts the items that were set aside back in the queue, oldest first. */
export async function requeueSetAside(): Promise<void> {
  const redis = getRedis();
  // Bounded by the list's own length; LMOVE is atomic, so an item is never in neither list.
  for (let left = redis ? await redis.llen(FAILED) : 0; redis && left > 0; left -= 1) await redis.lmove(FAILED, LIST, "left", "right");
}
