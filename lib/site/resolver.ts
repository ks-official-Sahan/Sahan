import "server-only";

import { getKv } from "@/lib/cache/redis";
import { createActiveUrlResolver, probeOrigin } from "@/lib/site/active-url";

// One active-origin resolver per candidate list, shared by lib/site-url.ts
// (canonicals, emailed links) and proxy.ts (the host redirect), so both agree
// on which domain is up. The answer is shared across instances through Redis.

// Bump the version when the probe rules change, so no older answer is reused.
const SHARED_KEY = "site-url:active:v3";

const globalForSite = globalThis as unknown as {
  sahanSiteUrl?: { key: string; resolver: ReturnType<typeof createActiveUrlResolver> };
};

export function activeUrlResolver(candidates: readonly string[]) {
  const key = `${SHARED_KEY} ${candidates.join(" ")}`;
  // A changed variable gets a fresh resolver; the cached answer belongs to the old list.
  if (globalForSite.sahanSiteUrl?.key !== key) {
    const kv = getKv();
    globalForSite.sahanSiteUrl = {
      key,
      resolver: createActiveUrlResolver({
        candidates,
        probe: (origin) => probeOrigin(origin),
        shared: {
          get: () => kv.get<string>(key),
          set: async (value, ttlSeconds) => {
            await kv.set(key, value, { ttlSeconds });
          },
        },
      }),
    };
  }
  return globalForSite.sahanSiteUrl.resolver;
}
