// What the GitHub fetch keeps (lib/github-feed/source.ts). It holds private
// repo names, so it never leaves the server as-is: buildFeed (view.ts) is the
// only way out, and it applies the visibility settings.

export interface RepoSnapshot {
  id: number;
  name: string;
  url: string;
  description: string | null;
  language: string | null;
  topics: string[];
  stars: number;
  forks: number;
  updatedAt: string;
  pushedAt: string | null;
  isPrivate: boolean;
  isFork: boolean;
  isArchived: boolean;
}

export interface EventSnapshot {
  id: string;
  type: string;
  repo: string;
  createdAt: string;
  isPublic: boolean;
}

export interface ContributionDay {
  date: string;
  count: number;
}

export interface GitHubSnapshot {
  fetchedAt: string;
  /** "token": GitHub's API as the owner (private data). "public": unauthenticated REST. */
  source: "token" | "public";
  /** GitHub's token expiry (ISO), from the response header; absent or null when the token never expires or none is set. Never public. */
  tokenExpiresAt?: string | null;
  user: {
    login: string;
    name: string | null;
    url: string;
    avatarUrl: string;
    bio: string | null;
    followers: number;
    following: number;
    publicRepos: number;
    privateRepos: number | null;
  };
  repos: RepoSnapshot[];
  events: EventSnapshot[];
  /** Last year, one array of days per week; null without a token. */
  contributions: { total: number; weeks: ContributionDay[][] } | null;
}
