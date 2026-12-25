import { after } from "next/server";

import { createCollectHandler } from "@sahan-sac/analytics-kit/collect";

import { createViewGate } from "@/lib/analytics/gate";
import { analytics } from "@/lib/analytics/store";
import { authKit } from "@/lib/auth/kit-config";
import { limit } from "@/lib/cache/ratelimit";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { clientIp } from "@/lib/security/ip";
import { siteOriginsFromEnv } from "@/lib/site/active-url";

// The page-view beacon (components/site/analytics/PageViewBeacon.tsx).
// proxy.ts already rejects cross-origin POSTs to /api/*; the handler answers
// 204 at once and records the view in after(), keyed by the daily visitor
// hash for the rate limit. The raw IP is only counted in this instance's
// memory for a minute (lib/analytics/gate.ts) and never stored.

function hostOf(url: string | undefined): string | null {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
}

const allowView = createViewGate();

const collect = createCollectHandler({
  store: analytics,
  // The same proxy trust as the rest of the app, so the visitor id hashes the
  // visitor's address, not a proxy's (every visitor would merge into one).
  clientIp: (request) => clientIp(request.headers, authKit.trustProxy),
  siteHosts: siteOriginsFromEnv().map(hostOf),
  allow: async (visitor) => (await limit("collect:visitor", visitor)).ok,
  defer: (task) => after(task),
  log,
});

export async function POST(request: Request) {
  // Read once here so a misconfigured env fails the route, not the deferred write.
  getEnv();
  // Refused views get the same answer, so a flood learns nothing and costs no Redis command.
  if (!(await allowView(clientIp(request.headers, authKit.trustProxy)))) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  return collect(request);
}
