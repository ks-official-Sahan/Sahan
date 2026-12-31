import { createHash } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";

import { parseApiClientConfig } from "@/lib/api-clients/config";
import { rateLimitHeaders, requestId } from "@/lib/api/rate-headers";
import { authKit, LIMITS } from "@/lib/auth/kit-config";
import { limit } from "@/lib/cache/ratelimit";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import type { ApiUseOutcome } from "@/lib/data/api-clients";
import { env } from "@/lib/env";
import { canonicalRequest, KEY_HEADER, KEY_ID_PATTERN, SIGNATURE_HEADER, verifyWithOverlap } from "@/lib/github-feed/signing";
import { getGitHubSnapshot } from "@/lib/github-feed/source";
import { buildFeed } from "@/lib/github-feed/view";
import { log } from "@/lib/log";
import { kept } from "@/lib/neon/kept";
import { saver } from "@/lib/neon/outbox";
import { getNpmSnapshot } from "@/lib/npm/source";
import { toFeedPackages } from "@/lib/npm/view";
import { timed } from "@/lib/observability/timing";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { getSetting } from "@/lib/settings/service";
import { openSecret } from "@/lib/webhooks/secret-box";

// Worst case GitHub fill: 6 sequential calls at 8 s each, plus Redis and the DB.
export const maxDuration = 60;

// The owner's GitHub profile, repos, activity and contribution calendar, for
// their other sites (docs/headless-api.md, "GitHub feed"). Signed requests only
// (lib/github-feed/signing.ts): every failure gets the same 401, so a caller
// cannot tell an unknown key from a bad or stale signature. What is shown is set
// in /admin/api-clients; private repos are opt-in and never linked.

const NO_STORE = { "Cache-Control": "private, no-store" } as const;
// lastUsedAt is written at most this often per client, not on every request.
const TOUCH_EVERY_MS = 60 * 60 * 1000;
/**
 * A removed key stops working at once (its copy is dropped), and within this long if that purge and its
 * retries failed. Longer than the hour between two calls of a client, or the copy would never be used.
 */
const CLIENT_COPY_SECONDS = 6 * 3600;

export const GET = timed(async function GET(request: NextRequest) {
  // Every answer carries the request id; answers past the key check also carry that key's rate headers.
  const rid = requestId(request.headers);
  const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
    NextResponse.json(body, { status, headers: { ...NO_STORE, "X-Request-Id": rid, ...headers } });
  const unauthorized = () => json({ error: "Unauthorized." }, 401);
  const tooMany = (headers: Record<string, string>) => json({ error: "Too many requests." }, 429, headers);

  const ip = clientIp(request.headers, authKit.trustProxy);
  if (ip !== UNKNOWN_IP) {
    const rate = await limit("github:ip", createHash("sha256").update(ip).digest("hex").slice(0, 32));
    // Only the refusal carries the per-IP numbers: before the key check, nothing else is said.
    if (!rate.ok) return tooMany(rateLimitHeaders(LIMITS["github:ip"], rate));
  }

  const master = env.INTERNAL_SIGNING_SECRET;
  const keyId = request.headers.get(KEY_HEADER) ?? "";
  if (!master || !KEY_ID_PATTERN.test(keyId)) return unauthorized();

  // On Neon Free the row comes from its encrypted copy (lib/neon/rest.ts, kept.ts). The copy is sealed with the
  // server's own secret, dropped by every change in /admin/api-clients, and read again after six hours at most.
  const client = await kept("feeds", ["api-client", keyId], [TAGS.apiClients], () => repos.apiClients.findByKeyId(keyId), CLIENT_COPY_SECONDS);
  if (!client) return unauthorized();
  const now = new Date();
  const canonical = canonicalRequest(request.method, request.nextUrl.pathname, request.nextUrl.searchParams);
  const { previousSecretCipher, previousSecretUntil } = client;
  let verified: boolean;
  try {
    verified = verifyWithOverlap(
      openSecret(client.secretCipher, master),
      previousSecretCipher && previousSecretUntil ? { open: () => openSecret(previousSecretCipher, master), until: previousSecretUntil } : null,
      canonical,
      request.headers.get(SIGNATURE_HEADER),
      now.getTime()
    );
  } catch {
    log.error("api client secret could not be opened", { clientId: client.id });
    return unauthorized();
  }
  if (!verified) return unauthorized();

  // Counted after the response is sent, so the count never slows or fails a request.
  const save = saver("feeds");
  const count = (outcome: ApiUseOutcome) => after(() => save(["apiClients", "recordUse", client.id, now, outcome]).catch(() => undefined));

  const keyRate = await limit("github:key", client.id);
  const keyHeaders = rateLimitHeaders(LIMITS["github:key"], keyRate);
  if (!keyRate.ok) {
    count("limited");
    return tooMany(keyHeaders);
  }

  if (!client.lastUsedAt || now.getTime() - client.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    after(() => save(["apiClients", "touch", client.id, now]).catch(() => undefined));
  }

  try {
    // The client's own choices came with its row, so a configured client adds no query.
    const config = parseApiClientConfig(client.config);
    const [snapshot, site, npm] = await Promise.all([
      getGitHubSnapshot(),
      config.github ? null : getSetting("github.feed"),
      // npm being down never fails the GitHub answer: the field is left out instead.
      config.packages.show
        ? getNpmSnapshot().catch((error: unknown) => {
            log.warn("npm packages unavailable for the feed", { error: error instanceof Error ? error.message : String(error) });
            return null;
          })
        : null,
    ]);
    const feed = buildFeed(snapshot, config.github ?? site!);
    count("ok");
    return json(npm ? { ...feed, packages: toFeedPackages(npm.packages, config.packages) } : feed, 200, keyHeaders);
  } catch (error) {
    // An upstream outage with no saved copy, not a fault here: the caller gets 503 and the count shows it.
    log.warn("github feed unavailable", { requestId: rid, error: error instanceof Error ? error.message : String(error) });
    count("failed");
    return json({ error: "GitHub data is unavailable. Try again later." }, 503, { ...keyHeaders, "Retry-After": "300" });
  }
});
