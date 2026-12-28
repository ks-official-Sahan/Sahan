import "server-only";

import { cached, EXTERNAL_REVALIDATE_SECONDS } from "@/lib/cache/cached";
import { kv } from "@/lib/cache/redis";
import { TAGS } from "@/lib/cache/tags";
import { env } from "@/lib/env";
import { log } from "@/lib/log";

import { assertNoBackoff, loadWithLastGood, rememberLastGood } from "./last-good";
import { parseTokenExpiry } from "./token-expiry";
import type { ContributionDay, EventSnapshot, GitHubSnapshot, RepoSnapshot } from "./types";

// Fetches the owner's GitHub data (tag github:feed; how often: see cachedSnapshot below). With
// GITHUB_TOKEN it reads as the owner (GraphQL viewer + authenticated events), so
// private repos, private events and the contribution calendar are included;
// without one it falls back to public REST and has no calendar. A failed fetch
// throws, so an error is never cached; getGitHubSnapshot then serves the last
// good copy (last-good.ts) and answers 503 only when there is none.

const PUBLIC_LOGIN = "ks-official-Sahan";
const TIMEOUT_MS = 8000;
const MAX_REPO_PAGES = 5;
const API = "https://api.github.com";

// The token's expiry rides on every authenticated REST response (token-expiry.ts).
async function githubRaw<T>(path: string, token: string | undefined, init?: RequestInit): Promise<{ body: T; tokenExpiresAt: string | null }> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GitHub ${path} answered ${res.status}`);
  return { body: (await res.json()) as T, tokenExpiresAt: parseTokenExpiry(res.headers.get("github-authentication-token-expiration")) };
}

async function github<T>(path: string, token: string | undefined, init?: RequestInit): Promise<T> {
  return (await githubRaw<T>(path, token, init)).body;
}

const REPO_FIELDS = `databaseId name url description primaryLanguage { name } stargazerCount forkCount updatedAt pushedAt isPrivate isFork isArchived repositoryTopics(first: 10) { nodes { topic { name } } }`;
// One page of the owner's repos, newest push first; the first query and every next page share it.
const REPO_PAGE = `repositories(first: 100, after: $after, ownerAffiliations: OWNER, orderBy: { field: PUSHED_AT, direction: DESC }) {
  pageInfo { hasNextPage endCursor } nodes { ${REPO_FIELDS} }
}`;

interface GqlRepo {
  databaseId: number;
  name: string;
  url: string;
  description: string | null;
  primaryLanguage: { name: string } | null;
  stargazerCount: number;
  forkCount: number;
  updatedAt: string;
  pushedAt: string | null;
  isPrivate: boolean;
  isFork: boolean;
  isArchived: boolean;
  repositoryTopics: { nodes: { topic: { name: string } }[] };
}

interface GqlViewer {
  login: string;
  name: string | null;
  url: string;
  avatarUrl: string;
  bio: string | null;
  followers: { totalCount: number };
  following: { totalCount: number };
  publicRepos: { totalCount: number };
  privateRepos: { totalCount: number };
  repositories: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: GqlRepo[] };
  contributionsCollection: { contributionCalendar: { totalContributions: number; weeks: { contributionDays: { date: string; contributionCount: number }[] }[] } };
}

async function graphql<T>(token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const json = await github<{ data?: T; errors?: { message: string }[] }>("/graphql", token, {
    method: "POST",
    body: JSON.stringify({ query, variables }),
    headers: { "Content-Type": "application/json" },
  });
  if (!json.data || json.errors?.length) throw new Error(`GitHub GraphQL: ${json.errors?.[0]?.message ?? "no data"}`);
  return json.data;
}

const fromGql = (repo: GqlRepo): RepoSnapshot => ({
  id: repo.databaseId,
  name: repo.name,
  url: repo.url,
  description: repo.description,
  language: repo.primaryLanguage?.name ?? null,
  topics: repo.repositoryTopics.nodes.map((node) => node.topic.name),
  stars: repo.stargazerCount,
  forks: repo.forkCount,
  updatedAt: repo.updatedAt,
  pushedAt: repo.pushedAt,
  isPrivate: repo.isPrivate,
  isFork: repo.isFork,
  isArchived: repo.isArchived,
});

interface RestEvent {
  id: string;
  type: string;
  repo: { name: string };
  created_at: string;
  public: boolean;
}

const fromRestEvents = (events: RestEvent[]): EventSnapshot[] =>
  events.map((event) => ({ id: event.id, type: event.type, repo: event.repo.name, createdAt: event.created_at, isPublic: event.public }));

async function withToken(token: string): Promise<GitHubSnapshot> {
  const first = await graphql<{ viewer: GqlViewer }>(
    token,
    `query($after: String) { viewer {
      login name url avatarUrl bio
      followers { totalCount } following { totalCount }
      publicRepos: repositories(ownerAffiliations: OWNER, privacy: PUBLIC) { totalCount }
      privateRepos: repositories(ownerAffiliations: OWNER, privacy: PRIVATE) { totalCount }
      ${REPO_PAGE}
      contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } }
    } }`,
    { after: null }
  );
  const viewer = first.viewer;
  const repos = [...viewer.repositories.nodes];
  let page = viewer.repositories.pageInfo;
  for (let i = 1; i < MAX_REPO_PAGES && page.hasNextPage; i++) {
    const next = await graphql<{ viewer: { repositories: GqlViewer["repositories"] } }>(
      token,
      `query($after: String) { viewer { ${REPO_PAGE} } }`,
      { after: page.endCursor }
    );
    repos.push(...next.viewer.repositories.nodes);
    page = next.viewer.repositories.pageInfo;
  }
  // Authenticated as the owner, /users/{login}/events includes private events.
  const eventsRes = await githubRaw<RestEvent[]>(`/users/${encodeURIComponent(viewer.login)}/events?per_page=100`, token);
  const events = eventsRes.body;
  const calendar = viewer.contributionsCollection.contributionCalendar;
  return {
    fetchedAt: new Date().toISOString(),
    source: "token",
    tokenExpiresAt: eventsRes.tokenExpiresAt,
    user: {
      login: viewer.login,
      name: viewer.name,
      url: viewer.url,
      avatarUrl: viewer.avatarUrl,
      bio: viewer.bio,
      followers: viewer.followers.totalCount,
      following: viewer.following.totalCount,
      publicRepos: viewer.publicRepos.totalCount,
      privateRepos: viewer.privateRepos.totalCount,
    },
    repos: repos.map(fromGql),
    events: fromRestEvents(events),
    contributions: {
      total: calendar.totalContributions,
      weeks: calendar.weeks.map((week): ContributionDay[] => week.contributionDays.map((day) => ({ date: day.date, count: day.contributionCount }))),
    },
  };
}

interface RestRepo {
  id: number;
  name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  forks_count: number;
  updated_at: string;
  pushed_at: string | null;
  private: boolean;
  fork: boolean;
  archived: boolean;
}

interface RestUser {
  login: string;
  name: string | null;
  html_url: string;
  avatar_url: string;
  bio: string | null;
  followers: number;
  following: number;
  public_repos: number;
}

async function withoutToken(): Promise<GitHubSnapshot> {
  const login = encodeURIComponent(PUBLIC_LOGIN);
  const [user, repos, events] = await Promise.all([
    github<RestUser>(`/users/${login}`, undefined),
    github<RestRepo[]>(`/users/${login}/repos?type=owner&sort=pushed&per_page=100`, undefined),
    github<RestEvent[]>(`/users/${login}/events/public?per_page=100`, undefined),
  ]);
  return {
    fetchedAt: new Date().toISOString(),
    source: "public",
    user: {
      login: user.login,
      name: user.name,
      url: user.html_url,
      avatarUrl: user.avatar_url,
      bio: user.bio,
      followers: user.followers,
      following: user.following,
      publicRepos: user.public_repos,
      privateRepos: null,
    },
    repos: repos.map((repo) => ({
      id: repo.id,
      name: repo.name,
      url: repo.html_url,
      description: repo.description,
      language: repo.language,
      topics: repo.topics ?? [],
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      updatedAt: repo.updated_at,
      pushedAt: repo.pushed_at,
      isPrivate: repo.private,
      isFork: repo.fork,
      isArchived: repo.archived,
    })),
    events: fromRestEvents(events),
    contributions: null,
  };
}

/** Fetches straight from GitHub. `token` is GITHUB_TOKEN, passed in by the caller. */
export function fetchGitHubSnapshot(token: string | undefined): Promise<GitHubSnapshot> {
  return token ? withToken(token) : withoutToken();
}

// Separate copies per mode, so a public-only copy never stands in for the token's.
// v1: the copy outlives deploys; bump it when GitHubSnapshot changes shape.
const lastGoodKey = (tokenSet: boolean) => `github:feed:last-good:v1:${tokenSet ? "token" : "public"}`;

async function fetchAndRemember(tokenSet: boolean): Promise<GitHubSnapshot> {
  await assertNoBackoff(kv, lastGoodKey(tokenSet));
  const snapshot = await fetchGitHubSnapshot(tokenSet ? env.GITHUB_TOKEN : undefined);
  await rememberLastGood(kv, lastGoodKey(tokenSet), snapshot);
  return snapshot;
}

// The page life only: at request time Redis keeps a copy five minutes (REDIS_CACHE_CAP_SECONDS), so the feed API and the admin stay that fresh.
const cachedSnapshot = cached(fetchAndRemember, ["github", "feed"], { tags: [TAGS.githubFeed], revalidate: EXTERNAL_REVALIDATE_SECONDS, live: true });

function withLastGood(tokenSet: boolean, load: () => Promise<GitHubSnapshot>): Promise<GitHubSnapshot> {
  return loadWithLastGood(kv, lastGoodKey(tokenSet), load, (error, copy) =>
    log.warn("github feed serving last good copy", {
      error: error instanceof Error ? error.message : String(error),
      fetchedAt: copy.fetchedAt,
    })
  );
}

/**
 * The owner's GitHub data, refreshed at most hourly. When GitHub cannot be
 * read it serves the last good copy (up to 7 days old; fetchedAt says when);
 * throws only when there is none.
 */
export function getGitHubSnapshot(): Promise<GitHubSnapshot> {
  const tokenSet = Boolean(env.GITHUB_TOKEN);
  return withLastGood(tokenSet, () => cachedSnapshot(tokenSet));
}

/**
 * getGitHubSnapshot without its own cache entry, for a caller that runs inside
 * its own "use cache" scope: a nested fill that throws fails the prerender even
 * when the caller catches it, so the error must stay in the caller's scope.
 */
export function readGitHubSnapshot(): Promise<GitHubSnapshot> {
  const tokenSet = Boolean(env.GITHUB_TOKEN);
  return withLastGood(tokenSet, () => fetchAndRemember(tokenSet));
}
