import assert from "node:assert/strict";
import { test } from "node:test";

import type { PostRow } from "@/lib/data/posts";

import { isPublicPost, sourceReaders, type ReaderDeps } from "./kinds";

const NOW = Date.parse("2026-12-23T00:00:00Z");
const PAST = new Date(NOW - 1000);
const FUTURE = new Date(NOW + 1000);
const MARKER = "PRIVATE-MARKER";

const repo = (id: number, over: object = {}) => ({
  id,
  name: `repo-${id}`,
  url: `https://github.com/o/repo-${id}`,
  description: "A repo.",
  language: "Go",
  topics: ["cli"],
  stars: 0,
  forks: 0,
  updatedAt: "2026-01-01T00:00:00Z",
  pushedAt: "2026-01-01T00:00:00Z",
  isPrivate: false,
  isFork: false,
  isArchived: false,
  ...over,
});

const post = (id: string, over: Partial<PostRow> = {}) =>
  ({
    id,
    slug: id,
    title: `Post ${id}`,
    excerpt: null,
    autoExcerpt: "Auto.",
    contentHtml: "<p>Body text.</p>",
    content: MARKER,
    seoTitle: MARKER,
    authorId: MARKER,
    status: "PUBLISHED",
    publishAt: null,
    noindex: false,
    ...over,
  }) as PostRow;

/** Only the reads a test names; any other throws. */
function readers(over: { github?: unknown; githubSettings?: unknown; repos?: Record<string, unknown> }) {
  return sourceReaders({
    repos: (over.repos ?? {}) as unknown as ReaderDeps["repos"],
    github: async () => over.github as Awaited<ReturnType<ReaderDeps["github"]>>,
    githubSettings: async () => over.githubSettings as Awaited<ReturnType<ReaderDeps["githubSettings"]>>,
    npm: async () => assert.fail("npm was read"),
    npmSettings: async () => assert.fail("npm settings were read"),
    now: () => NOW,
  });
}

test("a private repository is not a repository source, even when shown in the GitHub feed", async () => {
  const deps = readers({
    github: { repos: [repo(1), repo(2, { isPrivate: true, name: MARKER }), repo(3)], events: [{ message: MARKER }] },
    githubSettings: { hidden: ["repo-3"], shownPrivate: [MARKER], featured: [] },
  });
  const found = await deps.read("repository", ["1", "2", "3"]);
  assert.deepEqual(found.map((item) => item.id), ["1"]);
  assert.equal(JSON.stringify([found, await deps.list("repository")]).includes(MARKER), false);
});

test("a post is public only when published or due, and not noindex", () => {
  const cases: Array<[Partial<PostRow>, boolean]> = [
    [{}, true],
    [{ publishAt: PAST }, true],
    [{ publishAt: FUTURE }, false],
    [{ noindex: true }, false],
    [{ status: "DRAFT" }, false],
    [{ status: "ARCHIVED" }, false],
    [{ status: "SCHEDULED", publishAt: PAST }, true],
    [{ status: "SCHEDULED", publishAt: FUTURE }, false],
    [{ status: "SCHEDULED", publishAt: null }, false],
  ];
  for (const [over, expected] of cases) assert.equal(isPublicPost(post("a", over), NOW), expected, JSON.stringify(over));
});

test("a draft's id asked for as an earlier post does not come out; a public one gives only approved fields", async () => {
  const deps = readers({ repos: { posts: { findMany: async () => [post("a"), post("draft", { status: "DRAFT" })] } } });
  const found = await deps.read("post", ["a", "draft"]);
  assert.deepEqual(found.map((item) => item.id), ["a"]);
  assert.ok(found[0].text.includes("Body text.") && found[0].text.includes("/updates/a"));
  assert.equal(found[0].text.includes(MARKER), false);
});

test("feedback never gives the email, even if the row carried one", async () => {
  const row = { id: "f", name: "Ann", roleLine: "CTO", message: "Great.", email: "ann@private.test", ipHash: MARKER };
  const deps = readers({ repos: { feedback: { listPublic: async () => [row] } } });
  const all = JSON.stringify([await deps.read("feedback", ["f"]), await deps.list("feedback")]);
  assert.ok(all.includes("Great."));
  assert.equal(all.includes("ann@private.test") || all.includes(MARKER), false);
});

test("the list carries no text, and a private kind has no reader", async () => {
  const deps = readers({ repos: { feedback: { listPublic: async () => [{ id: "f", name: "Ann", roleLine: null, message: "x".repeat(500) }] } } });
  const [option] = await deps.list("feedback");
  assert.deepEqual(Object.keys(option).sort(), ["detail", "id", "kind", "label"]);
  assert.ok(option.detail!.length <= 80);
  assert.deepEqual(await deps.read("lead", ["x"]), []);
  assert.deepEqual(await deps.list("adminNote"), []);
});
