import { cacheLife, cacheTag } from "next/cache";

import { EXTERNAL_REVALIDATE_SECONDS } from "@/lib/cache/cached";
import { TAGS } from "@/lib/cache/tags";

export interface GitHubStats {
  username: string;
  profileUrl: string;
  publicRepos: number | null;
  followers: number | null;
  contributionsLastYear: number | null;
  source: "graphql" | "public" | "unavailable";
}

const GITHUB_USERNAME = "ks-official-sahan";
const REQUEST_TIMEOUT_MS = 5000;
// Same lives as the GitHub feed (lib/github-feed/public.ts). Expire stays over
// five minutes so the result remains part of the prerendered page.
const GOOD_LIFE = { stale: 300, revalidate: EXTERNAL_REVALIDATE_SECONDS, expire: 86_400 };
const RETRY_LIFE = { stale: 60, revalidate: 300, expire: 3600 };

/**
 * Fetches lightweight GitHub stats for the profile card.
 *
 * Prefers GitHub's authenticated GraphQL API (accurate contribution count,
 * including private contributions per the user's own profile visibility
 * setting) when a `GITHUB_TOKEN` env var is configured. Falls back to
 * GitHub's public REST API plus a community-maintained public
 * contributions endpoint (no token required) so this works out of the box
 * with zero configuration. Cached via Next.js fetch revalidation so this
 * behaves like a "near real-time" stat without hitting these APIs on
 * every page request.
 */
export async function getGitHubStats(): Promise<GitHubStats> {
  // Cached here, not by fetch's `next.revalidate`: with Cache Components a
  // bare fetch is uncached data, and a page revalidating in the background
  // (/about after a publish) fails on it instead of serving the last copy.
  "use cache";
  // "Refresh" in /admin/api-clients expires this tag (lib/actions/api-clients.ts).
  cacheTag(TAGS.githubFeed);
  cacheLife(GOOD_LIFE);
  const profileUrl = `https://github.com/${GITHUB_USERNAME}`;
  const token = process.env.GITHUB_TOKEN;

  if (token) {
    const viaGraphql = await getStatsViaGraphql(token);
    if (viaGraphql) return { ...viaGraphql, profileUrl };
  }

  const viaPublicApi = await getStatsViaPublicApi();
  if (viaPublicApi) return { ...viaPublicApi, profileUrl };

  // GitHub did not answer: retry soon instead of showing no stats for six hours.
  cacheLife(RETRY_LIFE);
  return {
    username: GITHUB_USERNAME,
    profileUrl,
    publicRepos: null,
    followers: null,
    contributionsLastYear: null,
    source: "unavailable",
  };
}

async function getStatsViaGraphql(
  token: string
): Promise<Omit<GitHubStats, "profileUrl"> | null> {
  const query = `
    query ($login: String!) {
      user(login: $login) {
        repositories(privacy: PUBLIC) { totalCount }
        followers { totalCount }
        contributionsCollection {
          contributionCalendar { totalContributions }
        }
      }
    }
  `;

  try {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables: { login: GITHUB_USERNAME } }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      next: { revalidate: EXTERNAL_REVALIDATE_SECONDS },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const user = json?.data?.user;
    if (!user) return null;

    return {
      username: GITHUB_USERNAME,
      publicRepos: user.repositories?.totalCount ?? null,
      followers: user.followers?.totalCount ?? null,
      contributionsLastYear:
        user.contributionsCollection?.contributionCalendar
          ?.totalContributions ?? null,
      source: "graphql",
    };
  } catch {
    return null;
  }
}

async function getStatsViaPublicApi(): Promise<Omit<
  GitHubStats,
  "profileUrl"
> | null> {
  const [profile, contributions] = await Promise.all([
    fetchJson(`https://api.github.com/users/${GITHUB_USERNAME}`),
    fetchJson(
      `https://github-contributions-api.jogruber.de/v4/${GITHUB_USERNAME}?y=last`
    ),
  ]);

  if (!profile && !contributions) return null;

  const contributionsLastYear = Array.isArray(contributions?.contributions)
    ? contributions.contributions.reduce(
        (sum: number, day: { count: number }) => sum + (day.count ?? 0),
        0
      )
    : null;

  return {
    username: GITHUB_USERNAME,
    publicRepos: profile?.public_repos ?? null,
    followers: profile?.followers ?? null,
    contributionsLastYear,
    source: "public",
  };
}

export interface GitHubRepo {
  name: string;
  url: string;
  description: string | null;
  language: string | null;
  stars: number;
}

interface RawRepo {
  name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  fork: boolean;
  archived: boolean;
  private?: boolean;
}

/** Own, live repos, most-starred first (ties: GitHub's order, most recently pushed). */
export function rankRepos(raw: unknown, limit: number): GitHubRepo[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawRepo[])
    // GITHUB_TOKEN may carry repo scope for the GitHub feed; the CV never lists a private repo.
    .filter((repo) => !repo.fork && !repo.archived && !repo.private)
    .sort((a, b) => b.stargazers_count - a.stargazers_count)
    .slice(0, limit)
    .map((repo) => ({
      name: repo.name,
      url: repo.html_url,
      description: repo.description,
      language: repo.language,
      stars: repo.stargazers_count,
    }));
}

/** Top public repos for the CV; [] when GitHub cannot be reached. Cached like the stats. */
export async function getTopRepos(limit = 6): Promise<GitHubRepo[]> {
  "use cache";
  cacheTag(TAGS.githubFeed);
  const token = process.env.GITHUB_TOKEN;
  const raw = await fetchJson(
    `https://api.github.com/users/${GITHUB_USERNAME}/repos?type=owner&sort=pushed&per_page=100`,
    token ? { Authorization: `Bearer ${token}` } : undefined
  );
  cacheLife(raw ? GOOD_LIFE : RETRY_LIFE);
  return rankRepos(raw, limit);
}

/** `auth` only ever goes to api.github.com, never to the third-party contributions API. */
async function fetchJson(url: string, auth?: Record<string, string>) {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/vnd.github+json", ...auth },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      next: { revalidate: EXTERNAL_REVALIDATE_SECONDS },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}
