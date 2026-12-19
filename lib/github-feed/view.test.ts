import assert from "node:assert/strict";
import { test } from "node:test";

import { githubFeedSchema } from "@/lib/settings/schema";

import { canonicalRequest, KEY_ID_PATTERN, newApiCredentials, signRequest, verifyRequest } from "./signing";
import type { GitHubSnapshot, RepoSnapshot } from "./types";
import { buildFeed } from "./view";

// Synthetic fixtures only: never a real private repo name.
const repo = (id: number, name: string, extra: Partial<RepoSnapshot> = {}): RepoSnapshot => ({
  id,
  name,
  url: `https://github.com/owner/${name}`,
  description: null,
  language: "TypeScript",
  topics: [],
  stars: 0,
  forks: 0,
  updatedAt: "2026-01-01T00:00:00Z",
  pushedAt: `2026-01-0${id}T00:00:00Z`,
  isPrivate: false,
  isFork: false,
  isArchived: false,
  ...extra,
});

const snapshot: GitHubSnapshot = {
  fetchedAt: "2026-12-16T00:00:00Z",
  source: "token",
  tokenExpiresAt: "2027-03-01T08:00:00.000Z",
  user: { login: "Owner", name: "O", url: "https://github.com/Owner", avatarUrl: "a", bio: null, followers: 1, following: 2, publicRepos: 3, privateRepos: 2 },
  repos: [
    repo(1, "public-one"),
    repo(2, "public-two"),
    repo(3, "secret-alpha", { isPrivate: true, url: "https://github.com/owner/secret-alpha" }),
    repo(4, "secret-beta", { isPrivate: true }),
  ],
  events: [
    { id: "e1", type: "PushEvent", repo: "owner/public-one", createdAt: "2026-12-15T00:00:00Z", isPublic: true },
    { id: "e2", type: "PushEvent", repo: "owner/secret-alpha", createdAt: "2026-12-14T00:00:00Z", isPublic: false },
    { id: "e3", type: "CreateEvent", repo: "owner/public-two", createdAt: "2026-12-13T00:00:00Z", isPublic: true },
  ],
  contributions: { total: 10, weeks: [[{ date: "2026-12-14", count: 3 }]] },
};

const settings = (value: Partial<ReturnType<typeof githubFeedSchema.parse>> = {}) => githubFeedSchema.parse(value);

test("defaults: public repos only, newest push first; private events off", () => {
  const feed = buildFeed(snapshot, settings());
  assert.deepEqual(feed.repos.map((r) => r.name), ["public-two", "public-one"]);
  assert.deepEqual(feed.events.map((e) => e.id), ["e1", "e3"]);
  const body = JSON.stringify(feed);
  assert.ok(!body.includes("secret-alpha") && !body.includes("secret-beta"), "no private repo name leaks");
  assert.ok(!body.includes("tokenExpiresAt"), "the token expiry is never public");
});

test("a private repo shows only when opted in, without a link", () => {
  const feed = buildFeed(snapshot, settings({ shownPrivate: [3] }));
  const shown = feed.repos.find((r) => r.id === 3);
  assert.equal(shown?.html_url, null);
  assert.equal(shown?.private, true);
  assert.ok(!JSON.stringify(feed).includes("secret-beta"));
  assert.ok(!JSON.stringify(feed).includes("github.com/owner/secret-alpha"));
});

test("private events are anonymised: no repo name, no GitHub id", () => {
  const feed = buildFeed(snapshot, settings({ showPrivateEvents: true }));
  const event = feed.events.find((e) => e.private);
  assert.deepEqual(event, { id: "private-1", type: "PushEvent", repo: { name: null }, created_at: "2026-12-14T00:00:00Z", private: true });
  assert.ok(!JSON.stringify(feed).includes("secret-alpha"));
  assert.ok(!JSON.stringify(feed).includes("e2"));
});

test("featured come first in the chosen order; hidden repos and their events are dropped", () => {
  const feed = buildFeed(snapshot, settings({ featured: [1, 4, 2], hidden: [2] }));
  assert.deepEqual(feed.repos.map((r) => [r.name, r.featured]), [["public-one", true]]);
  assert.deepEqual(feed.events.map((e) => e.id), ["e1"]);
});

test("a public event in a repo made private since is dropped unless that repo is shown", () => {
  const withOldEvent = {
    ...snapshot,
    events: [{ id: "e9", type: "PushEvent", repo: "owner/secret-beta", createdAt: "2026-12-12T00:00:00Z", isPublic: true }],
  };
  assert.deepEqual(buildFeed(withOldEvent, settings()).events, []);
  assert.deepEqual(buildFeed(withOldEvent, settings({ shownPrivate: [4] })).events.map((e) => e.id), ["e9"]);
});

test("public events can be switched off", () => {
  assert.deepEqual(buildFeed(snapshot, settings({ showPublicEvents: false })).events, []);
});

test("signatures cover method, path and sorted query, and expire", () => {
  const { keyId, secret } = newApiCredentials();
  assert.match(keyId, KEY_ID_PATTERN);
  const canonical = canonicalRequest("GET", "/api/github/v1", new URLSearchParams("b=2&a=1"));
  assert.equal(canonical, "GET\n/api/github/v1\na=1&b=2");
  const now = 1_800_000_000;
  const header = signRequest(secret, canonical, now);
  assert.ok(verifyRequest(secret, canonical, header, now + 10));
  assert.ok(!verifyRequest(secret, canonical, header, now + 301), "stale");
  assert.ok(!verifyRequest(secret, canonicalRequest("GET", "/api/github/v1", new URLSearchParams()), header, now), "other query");
  assert.ok(!verifyRequest(`${secret}x`, canonical, header, now), "other secret");
});
