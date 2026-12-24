import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiOutcome } from "@sahan-sac/ai-core/providers";
import { PRIVATE_SOURCE_KINDS, type PostSourceKind, type PostSourceRef } from "@sahan-sac/blog-kit/sources";

import type { SourceDeps } from "@/lib/blog/sources/core";

import { runClaimsCheck } from "./claims";

const fields = (content: string) => ({ title: "Post", excerpt: "", content, coverMediaId: "", coverAlt: "", seoTitle: "", seoDescription: "" });

function setup(claims: string[], outcome: AiOutcome = { ok: true, text: JSON.stringify({ claims }) }) {
  const read: PostSourceKind[] = [];
  const prompts: string[] = [];
  const sources: SourceDeps = {
    list: async () => [],
    read: async (kind, ids) => {
      read.push(kind);
      return ids.filter((id) => id !== "gone").map((id) => ({ id, label: id, text: `TEXT-${kind}-${id}` }));
    },
  };
  const deps = {
    actor: { id: "u1", email: "dev@example.test", role: "DEVELOPER" },
    sources,
    ai: { providers: [{ name: "fake", generate: async ({ user }: { user: string }) => (prompts.push(user), outcome) }] },
  };
  return { deps, read, prompts };
}

test("a private source is neither read nor sent, even for a developer, and the writer is told", async () => {
  const { deps, read, prompts } = setup([]);
  const refs: PostSourceRef[] = [{ kind: "work", id: "a" }, ...PRIVATE_SOURCE_KINDS.map((kind) => ({ kind, id: "secret" }))];
  const result = await runClaimsCheck(fields("<p>Text.</p>"), { sources: refs, reference: "PASTED" }, deps);
  assert.ok(result.ok);
  assert.deepEqual(read, ["work"]);
  assert.match(prompts[0], /TEXT-work-a/);
  assert.match(prompts[0], /PASTED/);
  assert.doesNotMatch(prompts[0], /secret/);
  assert.equal(result.notes.length, 1);
  assert.match(result.notes[0], /private Post source was left out/);
});

test("links are shown to the model, and a finding still holds the editor's text", async () => {
  const { deps, prompts } = setup(["Used by Acme."]);
  const result = await runClaimsCheck(fields('<p>Used by <a href="https://acme.test">Acme</a>.</p>'), null, deps);
  assert.match(prompts[0], /Acme \[\[link\]\]/);
  assert.ok(result.ok);
  assert.deepEqual(result.findings.map((finding) => finding.place), [{ field: "content", text: "Used by Acme." }]);
});

test("a post with nothing saved says that only links counted, and a gone source is named as left out", async () => {
  const none = await runClaimsCheck(fields("<p>Text.</p>"), null, setup([]).deps);
  assert.ok(none.ok && /only its links/.test(none.notes[0]));
  const gone = await runClaimsCheck(fields("<p>Text.</p>"), { sources: [{ kind: "work", id: "gone" }], reference: "" }, setup([]).deps);
  assert.ok(gone.ok && gone.notes.length === 1 && /no longer available/.test(gone.notes[0]));
});

test("a failed model is a failure, not an empty result", async () => {
  assert.equal((await runClaimsCheck(fields("<p>Text.</p>"), null, setup([], { ok: false, errorClass: "http", retryable: false }).deps)).ok, false);
});
