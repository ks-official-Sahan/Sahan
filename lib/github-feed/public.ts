import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { EXTERNAL_REVALIDATE_SECONDS } from "@/lib/cache/cached";
import { TAGS } from "@/lib/cache/tags";
import { log } from "@/lib/log";
import type { GitHubFeedSetting } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";

import { isLastGoodCopy } from "./last-good";
import { toShowcase, type GitHubShowcase } from "./showcase";
import { readGitHubSnapshot } from "./source";
import { buildFeed } from "./view";

// The GitHub section of the public site. Read in-process (never over the
// signed /api/github/v1), through the same buildFeed privacy gate as the feed,
// then trimmed by toShowcase to public data only. Only that trimmed view is
// cached, so private repo names never enter this page's cache entry.
//
// Never throws: GitHub down with no last good copy is null, and the page
// renders without the section. The error is caught inside this scope (an error
// leaving a "use cache" fill fails the prerender even when caught outside),
// and a null is kept for 5 minutes only, so an outage does not hide the
// section for the full six hours.
const RETRY_LIFE = { stale: 60, revalidate: 300, expire: 3600 };

async function cachedShowcase(settings: GitHubFeedSetting): Promise<GitHubShowcase | null> {
  "use cache";
  cacheTag(TAGS.githubFeed);
  try {
    const snapshot = await readGitHubSnapshot();
    const showcase = toShowcase(buildFeed(snapshot, settings));
    // GitHub did not answer and this is the older copy: it may still list a repository
    // made private since. Ask again in five minutes, not in six hours.
    if (isLastGoodCopy(snapshot.fetchedAt)) cacheLife(RETRY_LIFE);
    else cacheLife({ stale: 300, revalidate: EXTERNAL_REVALIDATE_SECONDS, expire: 86_400 });
    return showcase;
  } catch (error) {
    log.warn("github showcase unavailable", { error: error instanceof Error ? error.message : String(error) });
    cacheLife(RETRY_LIFE);
    return null;
  }
}

/** The settings are part of the cache key, so an admin visibility change applies on the next render. */
export async function getGitHubShowcase(): Promise<GitHubShowcase | null> {
  return cachedShowcase(await getSetting("github.feed"));
}
