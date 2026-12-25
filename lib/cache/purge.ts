import { log } from "@/lib/log";

// Purging the shared Redis layer for invalidate(), with the retry apart from
// Next so it can be tested.

type Purge = (tag: string) => Promise<void>;

/** Waits before each retry of a failed purge, which runs after the response. */
const RETRY_DELAYS_MS = [5_000, 30_000];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Purges every tag in parallel. Returns the tags Redis did not take. */
export async function purgeTags(tags: readonly string[], purge: Purge): Promise<string[]> {
  const results = await Promise.allSettled(tags.map((tag) => purge(tag)));
  return tags.filter((tag, index) => {
    const result = results[index];
    if (result.status === "fulfilled") return false;
    log.warn("redis cache purge failed", { tag, error: String(result.reason) });
    return true;
  });
}

/** Tries the failed tags again. True once all of them are purged, false when every retry failed. */
export async function retryPurge(tags: readonly string[], purge: Purge, wait: (ms: number) => Promise<void> = sleep): Promise<boolean> {
  let left = [...tags];
  for (const delay of RETRY_DELAYS_MS) {
    await wait(delay);
    left = await purgeTags(left, purge);
    if (left.length === 0) return true;
  }
  log.error("redis cache purge gave up: public pages may stay old until they are saved again", { tags: left });
  return false;
}
