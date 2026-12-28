import type { Kv } from "@/lib/cache/memory";

// Keeps GitHub outages from turning into errors for callers. Each successful
// fetch is copied to a long-lived key. When a fetch fails, a short backoff key
// makes the next cache misses fail fast instead of retrying GitHub (8 s timeout
// per call), and the last good copy is served instead. Only with no copy at all
// does the error reach the caller. Redis errors are ignored: this layer is a
// fallback, never a gate. Warm cache hits never touch these keys.

export const LAST_GOOD_TTL_SECONDS = 7 * 24 * 3600;
export const BACKOFF_SECONDS = 60;

/** A fetch that just ran is seconds old. Older than this, an uncached read was answered from the last good copy. */
const FRESH_FETCH_MS = 2 * 60_000;

/** True when an uncached read (readGitHubSnapshot, readNpmSnapshot) returned the last good copy, not a new fetch. */
export function isLastGoodCopy(fetchedAt: string, now = Date.now()): boolean {
  return now - Date.parse(fetchedAt) > FRESH_FETCH_MS;
}

type Store = Pick<Kv, "get" | "set">;

const quiet = <T>(work: Promise<T>): Promise<T | null> => work.catch(() => null);
const backoffKey = (key: string) => `${key}:backoff`;

export function rememberLastGood<T>(store: Store, key: string, value: T): Promise<unknown> {
  return quiet(store.set(key, value, { ttlSeconds: LAST_GOOD_TTL_SECONDS }));
}

/** Call at the start of a cache miss: throws while a recent failure's backoff runs. */
export async function assertNoBackoff(store: Store, key: string): Promise<void> {
  if (await quiet(store.get(backoffKey(key)))) throw new Error("GitHub fetch backing off after a recent failure");
}

export async function loadWithLastGood<T>(
  store: Store,
  key: string,
  load: () => Promise<T>,
  onFallback: (error: unknown, copy: T) => void
): Promise<T> {
  try {
    return await load();
  } catch (error) {
    // nx: a miss that failed on the backoff itself must not extend it.
    await quiet(store.set(backoffKey(key), 1, { ttlSeconds: BACKOFF_SECONDS, nx: true }));
    const copy = await quiet(store.get<T>(key));
    if (!copy) throw error;
    onFallback(error, copy);
    return copy;
  }
}
