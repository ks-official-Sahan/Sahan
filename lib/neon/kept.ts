import "server-only";

import { after } from "next/server";

import { getKv } from "@/lib/cache/redis";
import { purgeRedisTag, readThrough } from "@/lib/cache/cached";
import { purgeTags, retryPurge } from "@/lib/cache/purge";
import type { Kv } from "@/lib/cache/memory";
import { isDbUnavailable } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import type { FallbackArea } from "@/lib/settings/schema";

import { databaseResting } from "./rest";
import { seal, unseal } from "./seal";

// Encrypted copies of what the live routes read from the database, used only
// while it rests or does not answer. A copy lives until its tag is purged
// (every admin change that touches it does so) or it is refreshed.

/** Seals values on the way in. Tag generations are plain strings and pass through. */
export function sealedKv(store: Kv, master: string): Kv {
  return {
    del: (...keys) => store.del(...keys),
    incr: (key, ttlSeconds) => store.incr(key, ttlSeconds),
    expire: (key, ttlSeconds) => store.expire(key, ttlSeconds),
    get: async <T,>(key: string) => {
      const value = await store.get<unknown>(key);
      if (typeof value !== "string" || !value.startsWith("v1.")) return value as T | null;
      try {
        return unseal<T>(value, master);
      } catch {
        // Sealed with an older secret: read again.
        return null;
      }
    },
    set: (key, value, options) => store.set(key, seal(value, master), options),
  };
}

function copies(): Kv | null {
  const master = getEnv().INTERNAL_SIGNING_SECRET;
  return master ? sealedKv(getKv(), master) : null;
}

/**
 * Reads the database, or the saved copy while `area` rests. Without a copy the
 * database is read once and the answer kept. With `maxAgeSeconds` an older copy
 * is read again, for a row that decides who gets in.
 */
export async function kept<T>(area: FallbackArea, name: string[], tags: string[], load: () => Promise<T>, maxAgeSeconds?: number): Promise<T> {
  let failure: unknown;
  if (!(await databaseResting(area))) {
    try {
      return await load();
    } catch (error) {
      if (!isDbUnavailable(error)) throw error;
      failure = error;
    }
  }
  const store = copies();
  if (!store) {
    if (failure) throw failure;
    return load();
  }
  const read = failure ? () => Promise.reject(failure) : load;
  return readThrough(store, ["kept", ...name], tags, maxAgeSeconds ?? 0, read, async () => maxAgeSeconds === undefined);
}

/** Drops every copy under `tag`, after a change the copy must not outlive. A failed purge is logged and tried again after the response, not thrown. */
export async function forgetKept(tag: string): Promise<void> {
  const failed = await purgeTags([tag], purgeRedisTag);
  if (failed.length === 0) return;
  try {
    after(() => retryPurge(failed, purgeRedisTag));
  } catch {
    // Outside a request: the failure is already logged.
  }
}

/** Reads the database now and keeps the answer, for a copy that must be there before it is needed. */
export async function keepFresh<T>(name: string[], tags: string[], load: () => Promise<T>): Promise<T> {
  const store = copies();
  return store ? readThrough(store, ["kept", ...name], tags, 0, load) : load();
}

/** One value that only Redis holds, encrypted. Null when missing or unreadable. */
export async function readSealed<T>(key: string): Promise<T | null> {
  return (await copies()?.get<T>(key)) ?? null;
}

export async function keepSealed(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  await copies()?.set(key, value, { ttlSeconds });
}
