import "server-only";

import { cached, EXTERNAL_REVALIDATE_SECONDS } from "@/lib/cache/cached";
import { kv } from "@/lib/cache/redis";
import { TAGS } from "@/lib/cache/tags";
import { assertNoBackoff, loadWithLastGood, rememberLastGood } from "@/lib/github-feed/last-good";
import { log } from "@/lib/log";

import { NPM_SCOPE, toNpmPackages, type NpmSnapshot } from "./view";

// Lists the owner's npm packages (tag npm:packages; how often: see cachedSnapshot below) from the
// public registry: no token, the scope's packages are public. One request: the
// search answer already carries each package's weekly downloads. A failed
// fetch throws, so an error is never cached; getNpmSnapshot then serves the
// last good copy (github-feed/last-good.ts), as the GitHub feed does.

const TIMEOUT_MS = 8000;
// shortcut: one page of search results filtered by name, since the registry has no public "list a scope" call
// with versions and downloads; the scope text matches about 170 packages today. Page through if it nears 250.
const SEARCH_URL = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(NPM_SCOPE)}&size=250`;
const LAST_GOOD_KEY = "npm:packages:last-good:v1";

export async function fetchNpmSnapshot(): Promise<NpmSnapshot> {
  const res = await fetch(SEARCH_URL, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`npm search answered ${res.status}`);
  const packages = toNpmPackages(await res.json());
  // An empty answer for a scope that has packages is a registry fault, not news: keep the last good copy.
  if (packages.length === 0) throw new Error("npm search listed no package in the scope");
  return { fetchedAt: new Date().toISOString(), packages };
}

async function fetchAndRemember(): Promise<NpmSnapshot> {
  await assertNoBackoff(kv, LAST_GOOD_KEY);
  const snapshot = await fetchNpmSnapshot();
  await rememberLastGood(kv, LAST_GOOD_KEY, snapshot);
  return snapshot;
}

// The page life only: at request time Redis keeps a copy five minutes (REDIS_CACHE_CAP_SECONDS), so the feed API and the admin stay that fresh.
const cachedSnapshot = cached(fetchAndRemember, ["npm", "packages"], { tags: [TAGS.npmPackages], revalidate: EXTERNAL_REVALIDATE_SECONDS, live: true });

const withLastGood = (load: () => Promise<NpmSnapshot>) =>
  loadWithLastGood(kv, LAST_GOOD_KEY, load, (error, copy) =>
    log.warn("npm packages serving last good copy", { error: error instanceof Error ? error.message : String(error), fetchedAt: copy.fetchedAt })
  );

/** The owner's npm packages, refreshed at most hourly; the last good copy when npm cannot be read. Throws only with no copy. */
export const getNpmSnapshot = (): Promise<NpmSnapshot> => withLastGood(() => cachedSnapshot());

/** getNpmSnapshot without its own cache entry, for a caller inside its own "use cache" scope (see readGitHubSnapshot). */
export const readNpmSnapshot = (): Promise<NpmSnapshot> => withLastGood(fetchAndRemember);
