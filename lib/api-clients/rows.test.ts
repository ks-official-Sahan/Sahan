import assert from "node:assert/strict";
import { test } from "node:test";

import type { GitHubSnapshot } from "@/lib/github-feed/types";
import type { NpmPackage } from "@/lib/npm/view";

import { overlapUntil, packageRows, repoRows } from "./rows";

test("each repository row carries its saved choices, featured in saved order", () => {
  const repo = (id: string, isPrivate = false) => ({ id, name: id, isPrivate, isFork: false, isArchived: false, language: "TypeScript" });
  const snapshot = { repos: [repo("a"), repo("b"), repo("c", true)] } as unknown as GitHubSnapshot;
  const rows = repoRows(snapshot, { featured: ["b", "a"], hidden: ["a"], shownPrivate: ["c"] } as never);

  assert.deepEqual(rows.map(({ id, featuredAt, hidden, shownPrivate }) => [id, featuredAt, hidden, shownPrivate]), [
    ["a", 2, true, false],
    ["b", 1, false, false],
    ["c", null, false, true],
  ]);
});

test("a package is shown unless it is hidden", () => {
  const packages = [{ name: "x", version: "1.0.0", weeklyDownloads: 5 }, { name: "y", version: "2.0.0", weeklyDownloads: 0 }] as unknown as NpmPackage[];
  assert.deepEqual(packageRows(packages, { featured: ["y"], hidden: ["x"] } as never), [
    { name: "x", version: "1.0.0", weeklyDownloads: 5, shown: false, featuredAt: null },
    { name: "y", version: "2.0.0", weeklyDownloads: 0, shown: true, featuredAt: 1 },
  ]);
});

test("the overlap text ends when the overlap does", () => {
  const until = new Date("2026-06-01T00:00:00Z");
  assert.equal(typeof overlapUntil(until, until.getTime() - 1), "string");
  assert.equal(overlapUntil(until, until.getTime()), null);
  assert.equal(overlapUntil(null, 0), null);
});
