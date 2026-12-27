import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { fetchGitHubSnapshot } from "./source";

// GitHub is the only thing faked: each test answers fetch by path.

afterEach(() => mock.restoreAll());

interface Call {
  path: string;
  authorization: string | null;
  body: { variables?: { after: string | null } } | null;
}

function github(answer: (call: Call) => unknown, headers: Record<string, string> = {}): Call[] {
  const calls: Call[] = [];
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const call = {
      path: url.replace("https://api.github.com", ""),
      authorization: new Headers(init.headers).get("authorization"),
      body: init.body ? JSON.parse(String(init.body)) : null,
    };
    calls.push(call);
    const body = answer(call);
    return body instanceof Response ? body : Response.json(body, { headers });
  });
  return calls;
}

const restRepo = { id: 1, name: "site", html_url: "https://github.com/o/site", description: null, language: "TypeScript", stargazers_count: 3, forks_count: 1, updated_at: "2026-12-01T00:00:00Z", pushed_at: null, private: false, fork: false, archived: false };
const restUser = { login: "o", name: null, html_url: "https://github.com/o", avatar_url: "https://a.test/o.png", bio: null, followers: 5, following: 2, public_repos: 9 };
const event = { id: "7", type: "PushEvent", repo: { name: "o/site" }, created_at: "2026-12-02T00:00:00Z", public: false };

const gqlRepo = (name: string, isPrivate = false) => ({
  databaseId: name.length, name, url: `https://github.com/o/${name}`, description: null, primaryLanguage: null, stargazerCount: 0, forkCount: 0,
  updatedAt: "2026-12-01T00:00:00Z", pushedAt: null, isPrivate, isFork: false, isArchived: false, repositoryTopics: { nodes: [{ topic: { name: "nextjs" } }] },
});
const viewer = (names: string[], next: string | null) => ({
  login: "o", name: "Owner", url: "https://github.com/o", avatarUrl: "https://a.test/o.png", bio: null,
  followers: { totalCount: 5 }, following: { totalCount: 2 }, publicRepos: { totalCount: 9 }, privateRepos: { totalCount: 4 },
  repositories: { pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes: names.map((name) => gqlRepo(name, name === "secret")) },
  contributionsCollection: { contributionCalendar: { totalContributions: 6, weeks: [{ contributionDays: [{ date: "2026-12-01", contributionCount: 6 }] }] } },
});

test("without a token the public API is read, and what it cannot know is null", async () => {
  const calls = github(({ path }) => (path.includes("/repos") ? [restRepo] : path.includes("/events") ? [event] : restUser));
  const snapshot = await fetchGitHubSnapshot(undefined);
  assert.equal(snapshot.source, "public");
  assert.equal(snapshot.user.privateRepos, null);
  assert.equal(snapshot.contributions, null);
  assert.deepEqual(snapshot.repos[0].topics, []);
  assert.deepEqual(snapshot.events, [{ id: "7", type: "PushEvent", repo: "o/site", createdAt: "2026-12-02T00:00:00Z", isPublic: false }]);
  assert.ok(calls.every((call) => call.authorization === null));
  assert.ok(calls.some((call) => call.path.includes("/events/public")));
});

test("with a token every page of repos, the calendar and the token's expiry are read", async () => {
  const calls = github(
    ({ path, body }) => (path === "/graphql" ? { data: { viewer: body?.variables?.after ? viewer(["secret"], null) : viewer(["site"], "page-2") } } : [event]),
    { "github-authentication-token-expiration": "2027-03-01 08:00:00 UTC" }
  );
  const snapshot = await fetchGitHubSnapshot("test-token");
  assert.equal(snapshot.source, "token");
  assert.deepEqual(snapshot.repos.map((repo) => [repo.name, repo.isPrivate]), [["site", false], ["secret", true]]);
  assert.deepEqual(snapshot.repos[0].topics, ["nextjs"]);
  assert.deepEqual(snapshot.contributions, { total: 6, weeks: [[{ date: "2026-12-01", count: 6 }]] });
  assert.equal(snapshot.tokenExpiresAt, "2027-03-01T08:00:00.000Z");
  assert.deepEqual(calls.map((call) => call.body?.variables?.after), [null, "page-2", undefined]);
  assert.ok(calls.every((call) => call.authorization === "Bearer test-token"));
});

test("an endless repo list stops after five pages", async () => {
  const calls = github(({ path }) => (path === "/graphql" ? { data: { viewer: viewer(["site"], "again") } } : []));
  await fetchGitHubSnapshot("test-token");
  assert.equal(calls.filter((call) => call.path === "/graphql").length, 5);
});

test("a rate limit or a GraphQL error throws, so it is never cached as data", async () => {
  github(() => new Response("{}", { status: 403 }));
  await assert.rejects(fetchGitHubSnapshot(undefined), /answered 403/);
  mock.restoreAll();
  github(() => ({ errors: [{ message: "Bad credentials" }] }));
  await assert.rejects(fetchGitHubSnapshot("test-token"), /Bad credentials/);
});
