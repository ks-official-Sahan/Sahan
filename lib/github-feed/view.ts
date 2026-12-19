import type { GitHubFeedSetting } from "@/lib/settings/schema";

import type { GitHubSnapshot, RepoSnapshot } from "./types";

// The signed feed's response (/api/github/v1). Field names follow GitHub's REST
// API, so a consumer of api.github.com (PPA-Web's frontend/lib/github.ts) reads
// it with the same types. Every field is copied by name: a GitHub object is
// never spread, so a new upstream field cannot leak.

export interface FeedRepo {
  id: number;
  name: string;
  /** null for a private repo: it is shown, never linked. */
  html_url: string | null;
  description: string | null;
  language: string | null;
  topics: string[];
  stargazers_count: number;
  forks_count: number;
  updated_at: string;
  pushed_at: string | null;
  private: boolean;
  fork: boolean;
  archived: boolean;
  featured: boolean;
}

export interface FeedEvent {
  id: string;
  type: string;
  /** name is null for an event in a private repository. */
  repo: { name: string | null };
  created_at: string;
  private: boolean;
}

export interface GitHubFeed {
  user: {
    login: string;
    name: string | null;
    html_url: string;
    avatar_url: string;
    bio: string | null;
    followers: number;
    following: number;
    public_repos: number;
    private_repos: number | null;
  };
  repos: FeedRepo[];
  events: FeedEvent[];
  contributions: GitHubSnapshot["contributions"];
  source: GitHubSnapshot["source"];
  generated_at: string;
}

/** Shown in the feed: not hidden, and public unless switched on one by one. */
export function isRepoShown(repo: RepoSnapshot, settings: GitHubFeedSetting): boolean {
  if (settings.hidden.includes(repo.id)) return false;
  return !repo.isPrivate || settings.shownPrivate.includes(repo.id);
}

function toFeedRepo(repo: RepoSnapshot, featured: boolean): FeedRepo {
  return {
    id: repo.id,
    name: repo.name,
    html_url: repo.isPrivate ? null : repo.url,
    description: repo.description,
    language: repo.language,
    topics: repo.topics,
    stargazers_count: repo.stars,
    forks_count: repo.forks,
    updated_at: repo.updatedAt,
    pushed_at: repo.pushedAt,
    private: repo.isPrivate,
    fork: repo.isFork,
    archived: repo.isArchived,
    featured,
  };
}

/** Featured repos first, in the order chosen; then the rest, most recently pushed first. */
export function buildFeed(snapshot: GitHubSnapshot, settings: GitHubFeedSetting): GitHubFeed {
  const shown = snapshot.repos.filter((repo) => isRepoShown(repo, settings));
  const byId = new Map(shown.map((repo) => [repo.id, repo]));
  const featured = settings.featured.flatMap((id) => byId.get(id) ?? []);
  const featuredIds = new Set(featured.map((repo) => repo.id));
  const rest = shown
    .filter((repo) => !featuredIds.has(repo.id))
    .sort((a, b) => (b.pushedAt ?? b.updatedAt).localeCompare(a.pushedAt ?? a.updatedAt));

  // Public events in a repo the feed doesn't show (hidden, or made private
  // since) are dropped. Private events never carry their repo name, payload or GitHub id.
  const owner = snapshot.user.login.toLowerCase();
  const hiddenNames = new Set(snapshot.repos.filter((repo) => !byId.has(repo.id)).map((repo) => `${owner}/${repo.name.toLowerCase()}`));
  let privateIndex = 0;
  const events = snapshot.events.flatMap((event): FeedEvent[] => {
    if (event.isPublic) {
      if (!settings.showPublicEvents || hiddenNames.has(event.repo.toLowerCase())) return [];
      return [{ id: event.id, type: event.type, repo: { name: event.repo }, created_at: event.createdAt, private: false }];
    }
    if (!settings.showPrivateEvents) return [];
    privateIndex += 1;
    return [{ id: `private-${privateIndex}`, type: event.type, repo: { name: null }, created_at: event.createdAt, private: true }];
  });

  const { user } = snapshot;
  return {
    user: {
      login: user.login,
      name: user.name,
      html_url: user.url,
      avatar_url: user.avatarUrl,
      bio: user.bio,
      followers: user.followers,
      following: user.following,
      public_repos: user.publicRepos,
      private_repos: user.privateRepos,
    },
    repos: [...featured.map((repo) => toFeedRepo(repo, true)), ...rest.map((repo) => toFeedRepo(repo, false))],
    events,
    contributions: snapshot.contributions,
    source: snapshot.source,
    generated_at: snapshot.fetchedAt,
  };
}
