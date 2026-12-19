import assert from "node:assert/strict";
import { test } from "node:test";

import { buildFeed } from "@/lib/github-feed/view";
import type { GitHubSnapshot } from "@/lib/github-feed/types";

import { DEFAULT_API_CLIENT_CONFIG, orderFeatured, parseApiClientConfig } from "./config";

test("config: an empty or damaged value follows the site and shows no packages", () => {
  for (const value of [{}, null, "x", { github: "all", packages: { show: "yes" } }]) {
    assert.deepEqual(parseApiClientConfig(value), DEFAULT_API_CLIENT_CONFIG);
  }
  assert.equal(DEFAULT_API_CLIENT_CONFIG.github, null);
  assert.equal(DEFAULT_API_CLIENT_CONFIG.packages.show, false);
});

test("config: saved choices survive a round trip", () => {
  const saved = {
    github: { featured: [2], hidden: [1], shownPrivate: [3], showPublicEvents: false, showPrivateEvents: false },
    packages: { show: true, hidden: ["@sahan-sac/a"], featured: ["@sahan-sac/b"] },
  };
  assert.deepEqual(parseApiClientConfig(JSON.parse(JSON.stringify(saved))), saved);
});

test("a private repo one client shows leaves no trace in another client's feed", () => {
  const repo = (id: number, name: string, isPrivate: boolean) => ({
    id,
    name,
    url: `https://github.com/owner/${name}`,
    description: `${name} description`,
    language: "TypeScript",
    topics: [],
    stars: 0,
    forks: 0,
    updatedAt: "2026-12-01T00:00:00Z",
    pushedAt: "2026-12-01T00:00:00Z",
    isPrivate,
    isFork: false,
    isArchived: false,
  });
  const snapshot: GitHubSnapshot = {
    fetchedAt: "2026-12-19T00:00:00Z",
    source: "token",
    user: { login: "owner", name: "O", url: "https://github.com/owner", avatarUrl: "a", bio: null, followers: 0, following: 0, publicRepos: 1, privateRepos: 1 },
    repos: [repo(1, "open-thing", false), repo(3, "secret-thing", true)],
    events: [{ id: "e1", type: "PushEvent", repo: "owner/secret-thing", createdAt: "2026-12-14T00:00:00Z", isPublic: false }],
    contributions: null,
  };

  const clientA = parseApiClientConfig({ github: { shownPrivate: [3] } });
  const clientB = parseApiClientConfig({ github: {} });
  assert.ok(clientA.github && clientB.github);
  assert.equal(JSON.stringify(buildFeed(snapshot, clientA.github)).includes("secret-thing"), true);
  assert.equal(JSON.stringify(buildFeed(snapshot, clientB.github)).includes("secret-thing"), false);
});

test("orderFeatured keeps an unlisted entry at its saved position", () => {
  // Saved order a, b, c. The form listed only a and c, and swapped them.
  assert.deepEqual(orderFeatured<string>([[2, "a"], [1, "c"]], ["a", "b", "c"], new Set(["a", "c"])), ["c", "a", "b"]);
  // Everything listed: only the submitted positions count.
  assert.deepEqual(orderFeatured<string>([[2, "a"], [1, "b"]], ["a", "b"], new Set(["a", "b"])), ["b", "a"]);
});
