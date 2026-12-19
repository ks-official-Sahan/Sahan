import assert from "node:assert/strict";
import { test } from "node:test";

import { choosePackages, toFeedPackages, toNpmPackages, type NpmPackage } from "./view";

const hit = (name: string, weekly: number, extra: Record<string, unknown> = {}) => ({
  package: {
    name,
    version: "1.2.3",
    description: `${name} description`,
    date: "2026-12-01T00:00:00.000Z",
    links: { repository: "git+https://github.com/owner/repo.git" },
    maintainers: [{ username: "someone", email: "someone@example.com" }],
    publisher: { username: "someone", email: "someone@example.com" },
    ...extra,
  },
  downloads: { weekly, monthly: weekly * 4 },
});

test("registry body: only the scope's packages, and only the named fields", () => {
  const packages = toNpmPackages({ objects: [hit("@sahan-sac/a", 5), hit("@other/b", 9), hit("sahan-sac-plain", 9), { package: null }] }, "@sahan-sac");
  assert.deepEqual(packages, [
    {
      name: "@sahan-sac/a",
      version: "1.2.3",
      description: "@sahan-sac/a description",
      repositoryUrl: "https://github.com/owner/repo",
      weeklyDownloads: 5,
      publishedAt: "2026-12-01T00:00:00.000Z",
    },
  ]);
  // Maintainer and publisher emails are in the registry answer; nothing of them is kept.
  assert.equal(JSON.stringify(packages).includes("example.com"), false);
});

test("registry body: an answer without a list throws, so the last good copy is kept", () => {
  assert.throws(() => toNpmPackages(null, "@sahan-sac"));
  assert.throws(() => toNpmPackages({ objects: "no" }, "@sahan-sac"));
});

const pkg = (name: string, weeklyDownloads: number): NpmPackage => ({
  name,
  version: "1.0.0",
  description: "",
  repositoryUrl: null,
  weeklyDownloads,
  publishedAt: null,
});
const ALL = [pkg("@sahan-sac/a", 1), pkg("@sahan-sac/b", 30), pkg("@sahan-sac/c", 20)];

test("choice: off shows nothing, whatever else is saved", () => {
  assert.deepEqual(choosePackages(ALL, { show: false, hidden: [], featured: ["@sahan-sac/a"] }), []);
});

test("choice: hidden are left out; featured lead in their order, the rest by weekly downloads", () => {
  const chosen = choosePackages(ALL, { show: true, hidden: ["@sahan-sac/b"], featured: ["@sahan-sac/a", "@sahan-sac/b", "@sahan-sac/gone"] });
  assert.deepEqual(
    chosen.map((p) => [p.name, p.featured]),
    [
      ["@sahan-sac/a", true],
      ["@sahan-sac/c", false],
    ],
  );
});

test("feed shape: snake case, with the npm link", () => {
  const [first] = toFeedPackages(ALL, { show: true, hidden: [], featured: [] });
  assert.deepEqual(first, {
    name: "@sahan-sac/b",
    version: "1.0.0",
    description: "",
    npm_url: "https://www.npmjs.com/package/@sahan-sac/b",
    repository_url: null,
    weekly_downloads: 30,
    published_at: null,
    featured: false,
  });
});
