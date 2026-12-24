import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiProvider } from "@sahan-sac/ai-core/providers";
import { placeSection } from "@sahan-sac/blog-kit/sections";
import type { SectionText, WritingSectionRow, WritingSessionRow } from "@/lib/data/writing";

import { CLAIM_MS, placedSections, writeSection, type SectionDeps } from "./sections";

const NOW = new Date("2026-12-23T10:00:00Z");
const section = (id: string, heading: string, position: number, over: Partial<WritingSectionRow> = {}): WritingSectionRow => ({
  id,
  sessionId: "s1",
  position,
  heading,
  notes: "",
  state: "waiting",
  html: "",
  summary: "",
  writtenBy: null,
  error: null,
  version: 1,
  updatedAt: NOW,
  ...over,
});
const DONE = { state: "done", html: "<h2>One</h2>\n<p>First.</p>\n", summary: "Said first.", writtenBy: "fake/fake-1" } as const;

const session = (over: Partial<WritingSessionRow> = {}): WritingSessionRow => ({
  id: "s1",
  postId: "p1",
  topicId: null,
  brief: "Race conditions",
  instructions: "",
  reference: "",
  tone: "Technical",
  length: "Medium",
  model: null,
  sources: [],
  version: 3,
  claimToken: null,
  claimedSectionId: null,
  claimUntil: null,
  createdById: null,
  createdAt: NOW,
  updatedAt: NOW,
  sections: [section("a", "One", 0, DONE), section("b", "Two", 1)],
  ...over,
});

/** One session, one post and one fake model, with the storage's rules for claims and versions. */
function world({ stored = session(), body = DONE.html as string, text = "Second.", whileWriting }: { stored?: WritingSessionRow; body?: string; text?: string | null; whileWriting?: () => void } = {}) {
  const state = { session: stored, body, prompts: [] as string[], purposes: [] as string[], ended: [] as string[], until: null as Date | null };
  const provider: AiProvider = {
    name: "fake",
    model: "fake-1",
    generate: async (prompt) => {
      state.prompts.push(prompt.user);
      whileWriting?.();
      return text === null ? { ok: false, errorClass: "quota", retryable: true } : { ok: true, text: JSON.stringify({ summary: "", bodyMarkdown: text }) };
    },
  };
  const end = (how: string) => {
    state.ended.push(how);
    state.session = { ...state.session, claimToken: null };
  };
  const deps: SectionDeps = {
    find: async () => state.session,
    post: async ({ postId }) => (postId ? { content: state.body, draft: true } : null),
    runStep: async (_session, _actor, call) => ({
      status: "ok",
      value: await call({ sourcesText: "", ai: { providers: [provider], record: (run) => void state.purposes.push(run.purpose) } }),
      mentions: () => [],
    }),
    claim: async ({ token }, now, until) => {
      if (state.session.claimToken) return null;
      state.until = new Date(until.getTime() - now.getTime());
      return (state.session = { ...state.session, claimToken: token });
    },
    release: async () => end("release"),
    fail: async (claim, error) => {
      end("fail");
      state.session = { ...state.session, sections: state.session.sections.map((row) => (row.id === claim.sectionId ? { ...row, state: "failed", error } : row)) };
    },
    save: async (_actor, saved: SectionText) => {
      const before = state.session;
      end("save");
      const current = before.sections.find(({ id }) => id === saved.sectionId);
      if (before.version !== saved.sessionVersion || current?.version !== saved.sectionVersion) return { status: "changed" };
      if (before.postId) state.body = placeSection(state.body, { sectionId: saved.sectionId, html: saved.html, sections: placedSections(before) });
      state.session = {
        ...state.session,
        sections: before.sections.map((row) => (row.id === saved.sectionId ? { ...row, state: "done", html: saved.html, summary: saved.summary, writtenBy: saved.writtenBy } : row)),
      };
      return { status: "saved", session: state.session, post: null };
    },
  };
  const run = (target: Partial<Parameters<typeof writeSection>[0]> = {}, over: Partial<SectionDeps> = {}) =>
    writeSection({ sessionId: "s1", ...target }, { actor: null, purpose: "blog-queue", deps: { ...deps, ...over } });
  return { state, run };
}

test("the first unfinished section is written, saved with its model and logged under the given Purpose", async () => {
  const { state, run } = world();
  const result = await run();
  assert.equal(result.status === "saved" && result.sectionId, "b");
  assert.equal(state.session.sections[1]!.writtenBy, "fake/fake-1");
  assert.match(state.session.sections[1]!.summary, /Second\./);
  assert.deepEqual(state.purposes, ["blog-queue"]);
  assert.ok(state.prompts[0]!.includes("First."));
  assert.ok(state.prompts[0]!.includes("Said first."));
  assert.equal((await run()).status, "complete");
  assert.equal(state.prompts.length, 1);
});

test("the writer's own edits between two sections survive", async () => {
  const edited = "<p>My intro.</p><h2>One</h2><p>First, as I like it.</p>";
  const { state, run } = world({ body: edited });
  await run();
  assert.ok(state.body.startsWith(edited));
  assert.match(state.body, /<h2[^>]*>Two<\/h2>/);
  assert.ok(state.prompts[0]!.includes("as I like it"));
});

test("a second request is refused, and that is not a failure", async () => {
  const { state, run } = world({ stored: session({ claimToken: "other" }) });
  assert.deepEqual(await run(), { status: "busy" });
  assert.deepEqual(state.ended, []);
  assert.equal(state.prompts.length, 0);
});

test("a claim outlives the 60 second request, so only a crash leaves one to expire", async () => {
  const { state, run } = world();
  await run();
  assert.equal(state.until?.getTime(), CLAIM_MS);
  assert.ok(CLAIM_MS > 60_000);
});

test("a section finished by someone else before the claim costs no model call", async () => {
  const { state, run } = world();
  assert.equal((await run({ sectionId: "a" })).status, "done");
  assert.deepEqual([state.prompts.length, state.ended], [0, ["release"]]);
  assert.equal((await run({ sectionId: "a", rewrite: true })).status, "saved");
});

test("a failed section keeps the finished ones and is the next to be tried", async () => {
  const { state, run } = world({ text: null });
  const result = await run();
  assert.equal(result.status, "failed");
  assert.deepEqual(state.session.sections.map((row) => row.state), ["done", "failed"]);
  assert.equal(state.body, DONE.html);
  assert.equal(state.session.claimToken, null);
});

test("a result after the Outline changed is handed back, not saved", async () => {
  const w = world({ whileWriting: () => void (w.state.session = { ...w.state.session, version: 4, sections: w.state.session.sections.map((row) => ({ ...row, version: 7 })) }) });
  const result = await w.run();
  assert.equal(result.status, "changed");
  assert.equal(result.status === "changed" && result.late?.sectionVersion, 7);
  assert.match(result.status === "changed" ? result.late!.html : "", /Second\./);
  assert.equal(w.state.body, DONE.html);
});

test("a late result of a removed section has nothing to be applied to", async () => {
  const w = world({ whileWriting: () => void (w.state.session = { ...w.state.session, version: 4, sections: w.state.session.sections.slice(0, 1) }) });
  const result = await w.run();
  assert.equal(result.status === "changed" && result.late, null);
});

test("an old Outline is not written from", async () => {
  const { state, run } = world();
  assert.equal((await run({ expectedVersion: 2 })).status, "stale");
  assert.equal(state.prompts.length, 0);
});

test("a Topic without a post keeps the text in its session", async () => {
  const { state, run } = world({ stored: session({ postId: null, topicId: "t1" }), body: "" });
  assert.equal((await run()).status, "saved");
  assert.ok(state.prompts[0]!.includes("First."));
  assert.equal(state.body, "");
});

test("unconfirmed sources end the claim and come back to be read", async () => {
  const { state, run } = world();
  const preview = { text: "New", digest: "d", items: [], dropped: [] };
  const result = await run({}, { runStep: async () => ({ status: "changed", preview }) });
  assert.deepEqual(result, { status: "sources", reason: "changed", preview });
  assert.deepEqual(state.ended, ["release"]);
});

test("the text is sanitized before it is saved", async () => {
  const { state, run } = world({ text: 'Hi <script>alert(1)</script><img src="x" onerror="alert(1)">' });
  await run();
  // Markdown turns raw HTML into text, so no tag is left to carry the attribute.
  assert.doesNotMatch(state.session.sections[1]!.html, /<(script|img)/);
});

test("an unexpected error ends the claim and is thrown on", async () => {
  const { state, run } = world();
  await assert.rejects(run({}, { save: async () => Promise.reject(new Error("db")) }), /db/);
  assert.deepEqual(state.ended, ["fail"]);
});
