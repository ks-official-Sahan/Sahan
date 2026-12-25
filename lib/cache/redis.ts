import "server-only";

import { Redis } from "@upstash/redis";
import { redisConfigFromEnv, RedisKv } from "@sahan-sac/auth-kit/cache/redis";

import { log } from "@/lib/log";

import { FailoverKv, MemoryKv, withTimeout, type Kv, type KvSetOptions } from "./memory";

// Upstash Redis when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are
// set and valid (https URL) and REDIS_ENABLED is not off, otherwise an
// in-memory store. A configured Redis that errors or times out falls back to
// memory for 30 s, then is tried again, so an outage never fails a request.
// Redis is never the source of truth for a security decision
// (docs/plan/admin-cms-adr.md, D7 and D8): it caches and limits. Every key is
// prefixed so the instance can be shared.

export const REDIS_PREFIX = "sahan:";
const PREFIX = REDIS_PREFIX;

type Env = Record<string, string | undefined>;

export function redisConfigured(env: Env = process.env): boolean {
  return redisConfigFromEnv(env) !== null;
}

const globalForKv = globalThis as unknown as {
  sahanRedis?: Redis | null;
  sahanKv?: Kv;
  sahanFailover?: FailoverKv | null;
  sahanFallback?: MemoryKv;
};

/** The Upstash client, or null when Redis is not configured. */
export function getRedis(): Redis | null {
  if (globalForKv.sahanRedis === undefined) {
    const config = redisConfigFromEnv();
    globalForKv.sahanRedis = config ? new Redis(config) : null;
  }
  return globalForKv.sahanRedis;
}

export function getKv(): Kv {
  if (!globalForKv.sahanKv) {
    const redis = getRedis();
    globalForKv.sahanFailover = redis
      ? new FailoverKv(new RedisKv(redis, PREFIX), (globalForKv.sahanFallback = new MemoryKv()), {
          onFailover: (error) => log.warn("redis unavailable, using memory for 30 s", { error: String(error) }),
        })
      : null;
    globalForKv.sahanKv = globalForKv.sahanFailover ?? new MemoryKv();
  }
  return globalForKv.sahanKv;
}

/** Sets on the fallback, then on the primary itself. Unlike FailoverKv, a primary that errors or hangs rejects. Exported for tests. */
export async function setOnBoth(primary: Kv, fallback: Kv, key: string, value: unknown, options?: KvSetOptions, timeoutMs = 1500): Promise<void> {
  await fallback.set(key, value, options);
  await withTimeout(primary.set(key, value, options), timeoutMs, "kv");
}

/**
 * A write every instance must see, such as a cache purge. `kv.set` hides a
 * Redis failure behind this instance's memory; this one rejects, so the caller
 * can retry or say so. This instance's memory is written too, for reads made
 * while it is degraded. Without Redis there is only the memory store.
 */
export async function setShared(key: string, value: unknown, options?: KvSetOptions): Promise<void> {
  const store = getKv();
  const redis = getRedis();
  if (redis && globalForKv.sahanFallback) await setOnBoth(new RedisKv(redis, PREFIX), globalForKv.sahanFallback, key, value, options);
  else await store.set(key, value, options);
}

/** Which backend is active, for the integration health screen. "upstash-degraded": configured but failing, memory serves for now. */
export function kvBackend(): "upstash" | "upstash-degraded" | "memory" {
  if (!getRedis()) return "memory";
  getKv();
  return globalForKv.sahanFailover?.degraded ? "upstash-degraded" : "upstash";
}

/** Writes and reads a 30 s probe key on Redis itself, never on the memory fallback. False when Redis is not configured. */
export async function pingRedis(): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return false;
  const key = `${PREFIX}health:ping`;
  await redis.set(key, Date.now(), { ex: 30 });
  return (await redis.get(key)) !== null;
}

/** Lazy handle: importing it never connects. */
export const kv: Kv = {
  get: <T = unknown>(key: string) => getKv().get<T>(key),
  set: (key, value, options) => getKv().set(key, value, options),
  del: (...keys) => getKv().del(...keys),
  incr: (key, ttlSeconds) => getKv().incr(key, ttlSeconds),
  expire: (key, ttlSeconds) => getKv().expire(key, ttlSeconds),
};
