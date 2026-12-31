import "server-only";

import { randomUUID } from "node:crypto";
import { cacheLife, cacheTag } from "next/cache";

import { isDbUnavailable } from "@/lib/data";
import { dbConfigured, isBuildPhase } from "@/lib/db/state";
import { log } from "@/lib/log";
import { databaseResting } from "@/lib/neon/rest";
import { noteCache } from "@/lib/observability/timing";

import { withTimeout, type Kv } from "./memory";
import { kv, setShared } from "./redis";

// The only file that wraps Next's cache. Cache Components is on
// (next.config.ts), so cached() runs its loader inside a "use cache" scope:
// cacheTag() for on-demand invalidation and cacheLife() for the time-based
// refresh replace unstable_cache and the revalidate segment config.
//
// The "use cache" entries of a production server are not kept in memory
// (cacheMaxMemorySize: 0 in next.config.ts): a purge would reach only the
// instance that ran it. A Redis (Upstash, or in-memory when unconfigured)
// read-through runs inside the scope as the durable layer, so any instance
// answers a warm key in one round trip instead of a database query. It is purged by tag on
// invalidate(). Within one deployment a copy lives as long as the page does: a shorter
// life woke the Neon database for five minutes each time one visitor came by.

/**
 * Safety net: how often a page rebuilds when nothing invalidated it. A saved
 * change shows at once through invalidate(). Every rebuild costs Vercel Active
 * CPU, and a page takes the shortest life of anything it reads, so one short
 * value here or in lib/site-url.ts makes the whole public site rebuild that often.
 */
export const DEFAULT_REVALIDATE_SECONDS = 86_400;

/**
 * How often `/about` and `/cv` rebuild for new GitHub and npm data. Each rebuild
 * with changed data costs Vercel ISR write units (about 150 for the two pages),
 * so not hourly. A save or "Refresh" in /admin/api-clients shows at once, and
 * that is also how a repository made private leaves sooner than this.
 */
export const EXTERNAL_REVALIDATE_SECONDS = 6 * 3600;

/**
 * Tries a fill makes before a connection-level database failure reaches the
 * caller. A build retries harder: one failed prerender fails the deploy. At
 * request time a real outage should reach the caller's fallback quickly.
 */
const fillAttempts = () => (isBuildPhase() ? 4 : 2);

/**
 * How long one try may take. Next fails the whole render when a "use cache"
 * fill is still waiting after 54 s, so a stalled database connection must
 * become an ordinary error (a retry, then the caller's fallback) well before.
 */
const FILL_ATTEMPT_MS = 10_000;

/**
 * Upper bound for a copy another deployment made (its code may have stored another shape, and a
 * migration may have changed the data), and for a `live` source.
 */
const REDIS_CACHE_CAP_SECONDS = 300;

/** This deployment, at build and at run time. Undefined off Vercel, where every copy keeps the short cap. */
const DEPLOYMENT = process.env.VERCEL_DEPLOYMENT_ID || undefined;

/**
 * How long a value stays in Redis after that, as the answer of last resort
 * while the database is unavailable. Longer than a Neon billing period, so a
 * suspended project does not take the public site down with it.
 */
const LAST_GOOD_SECONDS = 40 * 86_400;

export function cacheKey(...parts: string[]): string[] {
  return ["sahan", ...parts];
}

function redisDataKey(keyParts: string[]): string {
  return `kept:${cacheKey(...keyParts).join(":")}`;
}

function redisTagVersionKey(tag: string): string {
  return `tagversion:${tag}`;
}

/**
 * What the Redis layer stores: the value, plus the generation of each tag
 * when it was read. A hit counts only when every generation still matches,
 * so a purge invalidates every value under the tag without touching it. The
 * envelope also lets a null or undefined result be cached (a bare null is
 * indistinguishable from a missing key), so a lookup for something that does
 * not exist stops reaching the database on every request.
 */
interface Envelope<T> {
  v: T;
  g: string[];
  /** When it was read. Fresh for the caller's TTL, the last good copy after that. */
  t: number;
  /** The deployment that read it, when the caller names one. */
  d?: string;
}

const isEnvelope = <T,>(value: unknown): value is Envelope<T> =>
  typeof value === "object" && value !== null && Array.isArray((value as Envelope<T>).g) && typeof (value as Envelope<T>).t === "number";

const sameGenerations = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * The Redis read-through behind cached(). The value and the tags'
 * generations are read in parallel (one round trip: the Upstash client
 * pipelines concurrent commands into one request). Concurrent misses are not
 * merged here: "use cache" already shares one pending fill per cache key, and
 * a promise shared across renders would hang every waiter once the render
 * that started it ends (Next stops a finished prerender's pending IO).
 * A Redis failure is never an error: the value is loaded directly.
 * When the database is unavailable, an older copy answers instead of an error,
 * unless a purge has replaced its generation since: unpublished or edited
 * content never comes back.
 * While the database rests (`resting`), any copy that no purge replaced
 * answers, and a value with no copy is read once and kept.
 * With `deployment`, a copy from another one is fresh for REDIS_CACHE_CAP_SECONDS at most.
 * Exported for tests; use cached() everywhere else.
 */
export async function readThrough<T>(
  store: Kv,
  keyParts: string[],
  tags: string[],
  ttlSeconds: number,
  load: () => Promise<T>,
  resting: () => Promise<boolean> = async () => false,
  deployment?: string
): Promise<T> {
  const dataKey = redisDataKey(keyParts);
  let hit: unknown;
  let generations: string[];
  try {
    const [value, ...versions] = await Promise.all([store.get<unknown>(dataKey), ...tags.map((tag) => store.get<string>(redisTagVersionKey(tag)))]);
    hit = value;
    generations = versions.map((version) => String(version ?? 0));
  } catch {
    // Reading a failed generation lookup as "0" could match a value written
    // before a purge, so skip Redis for this call instead.
    noteCache("load");
    return load();
  }
  const kept = isEnvelope<T>(hit) && sameGenerations(hit.g, generations) ? hit : null;
  const freshSeconds = kept?.d === deployment ? ttlSeconds : Math.min(ttlSeconds, REDIS_CACHE_CAP_SECONDS);
  if (kept && Date.now() - kept.t < freshSeconds * 1000) {
    noteCache("redisHit");
    return kept.v;
  }
  const rests = await resting();
  if (kept && rests) {
    noteCache("redisHit");
    return kept.v;
  }
  noteCache("redisMiss");

  noteCache("load");
  let value: T;
  try {
    value = await load();
  } catch (error) {
    if (!kept || !isDbUnavailable(error)) throw error;
    log.warn("database unavailable, serving the last good copy", { key: dataKey, ageSeconds: Math.round((Date.now() - kept.t) / 1000) });
    return kept.v;
  }
  const envelope: Envelope<T> = { v: value, g: generations, t: Date.now(), d: deployment };
  // "Not found" answers stay short-lived: made-up addresses must not fill Redis.
  await store.set(dataKey, envelope, { ttlSeconds: value == null ? (rests ? 86_400 : ttlSeconds) : LAST_GOOD_SECONDS }).catch(() => false);
  return value;
}

/**
 * Starts a new Redis cache generation for `tag`. Old values expire by
 * themselves; no shared read/modify/write index can grow without
 * bound or lose concurrent cache-key registrations.
 *
 * The generation is a fresh random value, not a counter. A counter key that
 * expires restarts at 1 and can match a value written under the earlier "1"
 * before a purge, serving stale data. A random generation never repeats, and
 * an expired one reads as "0", whose values are older than this key's TTL
 * (longer than LAST_GOOD_SECONDS) and so already gone.
 *
 * Rejects when Redis did not take the write: other instances would go on
 * serving the old value, and a page rebuilt from it keeps it for a day.
 */
export async function purgeRedisTag(tag: string): Promise<void> {
  await setShared(redisTagVersionKey(tag), randomUUID(), { ttlSeconds: LAST_GOOD_SECONDS + 86_400 });
}

interface Entry {
  load: (...args: unknown[]) => Promise<unknown>;
  tags: string[];
  revalidate: number | false;
  select?: (value: unknown) => unknown;
  live?: boolean;
}

/**
 * Loaders by cache id. A "use cache" function's arguments and closure become
 * its cache key and must be serializable, so the loader itself cannot be
 * passed in or captured: cachedRun() receives the id and looks the loader up
 * here. cached() registers it before the first call can reach cachedRun().
 */
const registry = new Map<string, Entry>();

/** cacheLife for a revalidate window: refresh after it, keep serving stale for as long again, and at least a day. */
function lifeFor(revalidate: number) {
  return { stale: Math.min(revalidate, 300), revalidate, expire: Math.max(revalidate * 2, 86_400) };
}

/**
 * Retries a load that failed because the database could not answer (a reset
 * socket, a compute waking up). An error thrown inside a "use cache" fill
 * fails the whole prerender even when the caller catches it, so one dropped
 * connection would otherwise fail a production build. Query errors are
 * thrown at once.
 */
export async function retryUnavailable<T>(load: () => Promise<T>, attempts = fillAttempts(), waitMs = 500, attemptMs: number | null = FILL_ATTEMPT_MS): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await (attemptMs === null ? load() : withTimeout(load(), attemptMs, "cache fill"));
    } catch (error) {
      if (attempt >= attempts || !isDbUnavailable(error)) throw error;
      // 0.5 s, 1 s, 2 s: long enough for a dropped socket to be replaced.
      await new Promise((resolve) => setTimeout(resolve, waitMs * 2 ** (attempt - 1)));
    }
  }
}

async function cachedRun(id: string, args: unknown[]): Promise<unknown> {
  "use cache";
  const entry = registry.get(id);
  if (!entry) throw new Error(`cached(): no loader registered for "${id}"`);
  cacheTag(...entry.tags);
  if (entry.revalidate === false) cacheLife("max");
  else cacheLife(lifeFor(entry.revalidate));
  // A live source may make several outside requests, each with its own limit.
  const load = () => retryUnavailable(() => entry.load(...args), undefined, undefined, entry.live ? null : undefined);
  let value: unknown;
  if (entry.revalidate === false) {
    noteCache("load");
    value = await load();
  } else {
    const keyParts = args.length === 0 ? id.split(":") : [...id.split(":"), JSON.stringify(args)];
    const ttlSeconds = entry.live || !DEPLOYMENT ? Math.min(entry.revalidate, REDIS_CACHE_CAP_SECONDS) : entry.revalidate;
    value = await readThrough(kv, keyParts, entry.tags, ttlSeconds, load, entry.live ? undefined : () => databaseResting("pages"), DEPLOYMENT);
  }
  return entry.select ? entry.select(value) : value;
}

/**
 * Caches an async read under `keyParts`, tagged for on-demand invalidation.
 * Arguments must be serializable (they are part of the key). `select` runs
 * on every cache fill, after the Redis layer: the place for a filter that
 * reads the clock (a clock read outside a cache scope makes a page dynamic,
 * and the Redis copy may be older than the fill). Never put a
 * code-default fallback inside `fn`: throw instead and use loadOrNull()
 * outside, so a fallback is never cached. `live` keeps refreshing while the
 * database rests: for a source that is not the database, and for the admin.
 */
export function cached<Args extends unknown[], Result>(
  fn: (...args: Args) => Promise<Result>,
  keyParts: string[],
  options: { tags: string[]; revalidate?: number | false; select?: (value: Result) => Result; live?: boolean }
): (...args: Args) => Promise<Result> {
  const id = keyParts.join(":");
  registry.set(id, {
    load: fn as unknown as Entry["load"],
    tags: options.tags,
    revalidate: options.revalidate ?? DEFAULT_REVALIDATE_SECONDS,
    select: options.select as Entry["select"],
    live: options.live,
  });
  // Without a database every loader throws, and an error thrown inside a
  // "use cache" fill fails the prerender even when the caller catches it. So
  // the loader runs directly and its error reaches the caller's fallback
  // (loadOrNull, orDefault) outside any cache scope.
  return (...args: Args) => (dbConfigured() ? (cachedRun(id, args) as Promise<Result>) : fn(...args));
}
