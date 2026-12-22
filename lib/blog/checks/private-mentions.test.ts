import assert from "node:assert/strict";
import { test } from "node:test";

import type { PostSourceRef } from "@sahan-sac/blog-kit/sources";

import type { SourceDeps } from "@/lib/blog/sources/core";

import { privateMentionFindings } from "./private-mentions";

const repo: PostSourceRef = { kind: "privateRepository", id: "repo-77" };
const fields = (changes: object = {}) => ({ id: "p1", slug: "post", category: "Notes", tags: ["tools"], title: "Post", excerpt: "", content: "<p>We built a tool.</p>", coverMediaId: "", coverAlt: "", seoTitle: "", seoDescription: "", ...changes });

function setup(read?: SourceDeps["read"]) {
  const calls = { reads: 0, errors: [] as unknown[][] };
  // No isDeveloper: the check must work for a publisher who is not one.
  const deps: SourceDeps = {
    list: async () => [],
    read: async (kind, ids) => {
      calls.reads += 1;
      if (read) return read(kind, ids);
      return ids.map((id) => ({ id, label: "Secret Rocket", text: "", watch: { names: ["Secret Rocket"], links: ["https://git.test/me/secret-rocket"] } }));
    },
    onError: (...args) => void calls.errors.push(args),
  };
  return { deps, calls };
}
const run = (post: ReturnType<typeof fields>, deps: SourceDeps, refs: PostSourceRef[] = [repo]) => privateMentionFindings(post, async () => refs, deps);

test("each field that names or links to a private source is flagged, with one read", async () => {
  const { deps, calls } = setup();
  const findings = await run(fields({ seoTitle: "secret-rocket", content: '<p><a href="https://git.test/me/secret-rocket">here</a></p>' }), deps);
  assert.deepEqual(findings.map(({ kind, place }) => ({ kind, place })), [
    { kind: "private-source", place: { field: "content" } },
    { kind: "private-source", place: { field: "seoTitle" } },
  ]);
  assert.equal(calls.reads, 1);
});

test("a finding holds neither the detail nor the source", async () => {
  const findings = await run(fields({ title: "Secret Rocket", content: "<p>Secret <b>Rocket</b></p>" }), setup().deps);
  assert.equal(findings.length, 2);
  assert.doesNotMatch(JSON.stringify(findings), /rocket|repo|git\.test/i);
});

test("a private name in the slug, a tag or the category is flagged by field, without the name", async () => {
  const cases = [
    { field: "slug", changes: { slug: "how-we-built-secret-rocket" } },
    { field: "tags", changes: { tags: ["tools", "secret rocket"] } },
    { field: "category", changes: { category: "Secret Rocket" } },
  ];
  for (const { field, changes } of cases) {
    const findings = await run(fields(changes), setup().deps);
    assert.deepEqual(findings.map(({ kind, place }) => ({ kind, place })), [{ kind: "private-source", place: { field } }]);
    assert.ok(findings[0].message.includes(field));
    assert.doesNotMatch(JSON.stringify(findings), /rocket/i);
  }
});

test("a slug without the accents of the name is still flagged", async () => {
  const { deps } = setup(async (_kind, ids) => ids.map((id) => ({ id, label: "", text: "", watch: { names: ["Café Nord"], links: [] } })));
  assert.deepEqual((await run(fields({ slug: "a-site-for-cafe-nord" }), deps)).map((finding) => finding.place.field), ["slug"]);
});

test("a clean post, a public source and an unused cover description give no finding", async () => {
  const { deps, calls } = setup();
  assert.deepEqual(await run(fields({ coverAlt: "Secret Rocket" }), deps), []);
  assert.equal((await run(fields({ coverAlt: "Secret Rocket", coverMediaId: "m1" }), deps))[0].place.field, "coverAlt");
  calls.reads = 0;
  assert.deepEqual(await run(fields({ title: "Secret Rocket" }), deps, [{ kind: "work", id: "1" }]), []);
  assert.equal(calls.reads, 0);
});

test("a source that is gone or cannot be read is said once, and its error reported once", async () => {
  const failing = setup(async () => Promise.reject(new Error("down")));
  for (const { deps } of [setup(async () => []), failing]) {
    assert.deepEqual((await run(fields(), deps)).map((finding) => finding.kind), ["unchecked-source"]);
  }
  assert.equal(failing.calls.errors.length, 1);
});

test("one source that cannot be read does not hide what another one found", async () => {
  const good = setup().deps;
  const { deps } = setup(async (kind, ids) => (kind === "lead" ? Promise.reject(new Error("down")) : good.read(kind, ids)));
  const findings = await run(fields({ title: "Secret Rocket" }), deps, [repo, { kind: "lead", id: "l1" }]);
  assert.deepEqual(findings.map((finding) => finding.kind), ["private-source", "unchecked-source"]);
});

test("a writing session that cannot be read is said, not thrown", async () => {
  const errors: unknown[] = [];
  const findings = await privateMentionFindings(fields(), async () => Promise.reject(new Error("down")), setup().deps, (error) => errors.push(error));
  assert.deepEqual(findings.map((finding) => finding.kind), ["unchecked-source"]);
  assert.equal(errors.length, 1);
});
