import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_SOURCES, PRIVATE_SOURCE_KINDS, PUBLIC_SOURCE_KINDS, type PostSourceKind, type PostSourceRef } from "@sahan-sac/blog-kit/sources";

import { listSources, loadSourcesText, previewSources, type SourceDeps } from "./core";
import { publicSourceRefsSchema, sourceRefsSchema } from "./schema";

const editor = { id: "u1", email: "editor@example.test", role: "EDITOR" };
const work = (id: string): PostSourceRef => ({ kind: "work", id });

/** Live data as a mutable map, counting the reads. */
function fake(data: Record<string, string>) {
  const reads: Array<{ kind: PostSourceKind; ids: string[] }> = [];
  const deps: SourceDeps = {
    list: async (kind) => Object.keys(data).filter((key) => key.startsWith(`${kind}:`)).map((key) => ({ kind, id: key.split(":")[1], label: key })),
    read: async (kind, ids) => {
      reads.push({ kind, ids: [...ids] });
      return ids.flatMap((id) => (data[`${kind}:${id}`] ? [{ id, label: `${kind} ${id}`, text: data[`${kind}:${id}`] }] : []));
    },
  };
  return { data, deps, reads };
}

test("preview keeps the chosen order, reads each kind once and ignores a repeat", async () => {
  const { deps, reads } = fake({ "work:a": "A", "work:b": "B", "post:c": "C" });
  const preview = await previewSources([work("b"), { kind: "post", id: "c" }, work("a"), work("b")], editor, deps);
  assert.deepEqual(preview.items.map((item) => item.text), ["B", "C", "A"]);
  assert.equal(preview.text, "B\n\n---\n\nC\n\n---\n\nA");
  assert.deepEqual(reads, [{ kind: "work", ids: ["b", "a"] }, { kind: "post", ids: ["c"] }]);
});

test("an unchanged preview is sent as it was read", async () => {
  const { deps } = fake({ "work:a": "A" });
  const preview = await previewSources([work("a")], editor, deps);
  assert.deepEqual(await loadSourcesText([work("a")], editor, { digest: preview.digest }, deps), { status: "ok", preview });
});

test("text changed since the preview is refused with the new preview", async () => {
  const { data, deps } = fake({ "work:a": "A" });
  const { digest } = await previewSources([work("a")], editor, deps);
  data["work:a"] = "A changed";
  const result = await loadSourcesText([work("a")], editor, { digest }, deps);
  assert.equal(result.status, "changed");
  assert.equal(result.preview.text, "A changed");
});

test("an item no longer public is dropped, named by its ref and refuses the old preview", async () => {
  const { data, deps } = fake({ "work:a": "A", "work:b": "B" });
  const { digest } = await previewSources([work("a"), work("b")], editor, deps);
  delete data["work:b"];
  const result = await loadSourcesText([work("a"), work("b")], editor, { digest }, deps);
  assert.equal(result.status, "changed");
  assert.deepEqual(result.preview.dropped, [work("b")]);
  assert.equal(result.preview.text, "A");
});

test("nothing is sent without a confirmation", async () => {
  const { deps } = fake({ "work:a": "A" });
  assert.equal((await loadSourcesText([work("a")], editor, null, deps)).status, "unconfirmed");
});

test("a private kind is never read or listed, and answers as an unknown item, for every role", async () => {
  for (const role of ["EDITOR", "MANAGER", "SUPER_ADMIN", "CUSTOM"]) {
    for (const kind of PRIVATE_SOURCE_KINDS) {
      const { deps, reads } = fake({ [`${kind}:x`]: "SECRET" });
      const preview = await previewSources([{ kind, id: "x" }], { ...editor, role }, deps);
      assert.deepEqual({ text: preview.text, items: preview.items, dropped: preview.dropped }, { text: "", items: [], dropped: [{ kind, id: "x" }] });
      assert.deepEqual(reads, []);
      assert.deepEqual((await listSources({ ...editor, role }, deps)).options, []);
    }
  }
});

test("a kind that cannot be read is dropped and named, and the rest still works", async () => {
  const { deps } = fake({ "work:a": "A" });
  const failed: string[] = [];
  const broken: SourceDeps = {
    list: (kind) => (kind === "repository" ? Promise.reject(new Error("down")) : deps.list(kind)),
    read: (kind, ids) => (kind === "repository" ? Promise.reject(new Error("down")) : deps.read(kind, ids)),
    onError: (kind) => failed.push(kind),
  };
  const preview = await previewSources([{ kind: "repository", id: "1" }, work("a")], editor, broken);
  assert.equal(preview.text, "A");
  assert.deepEqual(preview.dropped, [{ kind: "repository", id: "1" }]);
  assert.deepEqual((await listSources(editor, broken)).unavailable, ["repository"]);
  assert.deepEqual(failed, ["repository", "repository"]);
});

test("one-click and the queue refuse a private kind in the request itself", () => {
  for (const kind of PUBLIC_SOURCE_KINDS) assert.ok(publicSourceRefsSchema.safeParse([{ kind, id: "x" }]).success);
  for (const kind of PRIVATE_SOURCE_KINDS) assert.equal(publicSourceRefsSchema.safeParse([{ kind, id: "x" }]).success, false);
  assert.equal(sourceRefsSchema.safeParse(Array.from({ length: MAX_SOURCES + 1 }, (_, i) => work(String(i)))).success, false);
});
