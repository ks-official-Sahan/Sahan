import assert from "node:assert/strict";
import { test } from "node:test";

import type { PostSourceRef } from "@sahan-sac/blog-kit/sources";

import type { BlogTopicRow } from "@/lib/data/blog-topics";
import { UniqueViolation } from "@/lib/data/errors";
import type { WritingSectionRow, WritingSessionRow, WritingSettings } from "@/lib/data/writing";

import { publicRefs, runTopicStep, startTopic, type SectionStepResult, type TopicStepDeps } from "./core";

const NOW = new Date("2026-12-23T10:00:00Z");
const DEVELOPER = { id: "dev", email: "dev@example.com", role: "DEVELOPER" };

function topicRow(over: Partial<BlogTopicRow> = {}): BlogTopicRow {
  return {
    id: "t1", title: "Race conditions", notes: "For beginners", sources: [], length: "Medium", tone: "Technical", position: 0, state: "writing",
    error: null, postId: null, startedAt: NOW, createdById: "author", sessionId: null, sectionsDone: 0, sectionsTotal: 0, ...over,
  };
}

const section = (id: string, state: WritingSectionRow["state"] = "waiting"): WritingSectionRow => ({
  id, sessionId: "s1", position: 0, heading: `Heading ${id}`, notes: "", state, html: "", summary: "", writtenBy: null, error: null, version: 1, updatedAt: NOW,
});

const sessionRow = (settings: WritingSettings, sections: WritingSectionRow[] = []): WritingSessionRow => ({
  ...settings, id: "s1", postId: null, topicId: "t1", version: 1, claimToken: null, claimedSectionId: null, claimUntil: null, createdById: null, createdAt: NOW, updatedAt: NOW, sections,
});

const SETTINGS: WritingSettings = { brief: "Race conditions", instructions: "", reference: "", tone: "Technical", length: "Medium", model: null, sources: [] };

function world({ topic = topicRow(), sections, outcomes = [], planError }: { topic?: BlogTopicRow | null; sections?: WritingSectionRow[]; outcomes?: SectionStepResult[]; planError?: string } = {}) {
  const state = { topic: topic && { ...topic }, session: sections ? sessionRow(SETTINGS, sections) : null };
  if (state.topic && state.session) state.topic.sessionId = "s1";
  const calls: string[] = [];
  const deps: TopicStepDeps = {
    topics: {
      find: async () => state.topic && { ...state.topic },
      fail: async (_id, error) => {
        state.topic = { ...state.topic!, state: "failed", error };
        return true;
      },
    },
    writing: {
      find: async () => state.session,
      create: async ({ topicId, postId, createdById, ...settings }) => {
        assert.equal(topicId, "t1");
        assert.equal(postId ?? null, null);
        assert.ok(createdById);
        state.session = sessionRow(settings);
        state.topic = { ...state.topic!, sessionId: "s1" };
        return state.session;
      },
    },
    async plan(session) {
      calls.push("plan");
      if (planError) return { ok: false, error: planError };
      state.session = { ...session, sections: [section("a"), section("b")] };
      return { ok: true, droppedSources: 1 };
    },
    async writeSection(session, target) {
      calls.push(`write ${target.id}`);
      const outcome = outcomes.shift() ?? { status: "written" };
      if (outcome.status === "written") state.session = { ...session, sections: session.sections.map((each) => (each.id === target.id ? { ...each, state: "done" } : each)) };
      return outcome;
    },
    async createDraft() {
      calls.push("draft");
      state.topic = { ...state.topic!, state: "ready", postId: "p1" };
      return "p1";
    },
  };
  return { state, calls, deps, step: () => runTopicStep("t1", DEVELOPER, deps) };
}

test("one step per call: the Outline, each section, then the draft", async () => {
  const { step, calls } = world();
  assert.deepEqual(await step(), { status: "continue", done: 0, total: 2, droppedSources: 1 });
  assert.deepEqual(await step(), { status: "continue", done: 1, total: 2 });
  assert.deepEqual(await step(), { status: "continue", done: 2, total: 2 });
  assert.deepEqual(await step(), { status: "ready", postId: "p1" });
  // Repeating the last one makes no second draft.
  assert.deepEqual(await step(), { status: "ready", postId: "p1" });
  assert.deepEqual(calls, ["plan", "write a", "write b", "draft"]);
});

test("a topic that is not being written is left alone", async () => {
  for (const [state, status] of [["waiting", "waiting"], ["failed", "failed"], ["ready", "ready"]] as const) {
    const { step, calls } = world({ topic: topicRow({ state, error: "No answer" }) });
    assert.equal((await step()).status, status);
    assert.deepEqual(calls, []);
  }
  assert.deepEqual(await world({ topic: null }).step(), { status: "gone" });
});

test("a refused claim is busy and does not fail the topic", async () => {
  const { step, state } = world({ sections: [section("a", "done"), section("b")], outcomes: [{ status: "busy" }] });
  assert.deepEqual(await step(), { status: "busy" });
  assert.equal(state.topic?.state, "writing");
});

test("a failure keeps its reason and the finished sections, and a retry starts at the unfinished one", async () => {
  const { step, state, calls } = world({ sections: [section("a", "done"), section("b")], outcomes: [{ status: "failed", error: "No provider answered." }] });
  assert.deepEqual(await step(), { status: "failed", error: "Heading b: No provider answered." });
  assert.equal(state.topic?.error, "Heading b: No provider answered.");
  assert.equal(state.session?.sections[0]!.state, "done");

  state.topic = { ...state.topic!, state: "writing", error: null };
  assert.deepEqual(await step(), { status: "continue", done: 2, total: 2 });
  assert.deepEqual(calls, ["write b", "write b"]);
});

test("a failed Outline fails the topic with its reason", async () => {
  const { step, state } = world({ planError: "No Outline." });
  assert.deepEqual(await step(), { status: "failed", error: "No Outline." });
  assert.equal(state.topic?.state, "failed");
});

test("an unexpected error leaves the topic writing, so the step can run again", async () => {
  const { state, deps } = world({ sections: [section("a")] });
  await assert.rejects(runTopicStep("t1", null, { ...deps, writeSection: async () => Promise.reject(new Error("timeout")) }), /timeout/);
  assert.equal(state.topic?.state, "writing");
});

test("two first steps at once share one session", async () => {
  const { state, deps, calls } = world();
  const raced: TopicStepDeps = {
    ...deps,
    writing: {
      ...deps.writing,
      create: async () => {
        state.session = sessionRow(SETTINGS, [section("a")]);
        state.topic = { ...state.topic!, sessionId: "s1" };
        throw new UniqueViolation();
      },
    },
  };
  assert.deepEqual(await runTopicStep("t1", null, raced), { status: "continue", done: 1, total: 1 });
  assert.deepEqual(calls, ["write a"]);
});

test("a stored private source is refused before anything is written, even for a developer", async () => {
  const sources: PostSourceRef[] = [{ kind: "work", id: "w1" }, { kind: "privateRepository", id: "r1" }, { kind: "lead", id: "l1" }];
  assert.deepEqual(publicRefs(sources), [{ kind: "work", id: "w1" }]);
  const refused = world({ topic: topicRow({ sources }) });
  assert.equal((await refused.step()).status, "failed");
  assert.equal(refused.state.session, null);
  assert.deepEqual(refused.calls, []);

  const allowed = world({ topic: topicRow({ sources: [{ kind: "work", id: "w1" }] }) });
  await allowed.step();
  assert.deepEqual(allowed.state.session?.sources, [{ kind: "work", id: "w1" }]);
});

test("starting is refused in another state, and a retry takes the edited settings", async () => {
  const saved: unknown[] = [];
  const topic = topicRow({ sessionId: "s1", notes: "New notes" });
  const tx = (started: boolean) => ({
    blogTopics: { find: async () => topic, start: async () => started },
    writing: { find: async () => sessionRow(SETTINGS, [section("a", "done")]), saveSettings: async (...args: unknown[]) => (saved.push(args[2]), true) },
  });
  assert.equal(await startTopic("t1", tx(false), { from: ["waiting"], now: NOW }), false);
  assert.deepEqual(saved, []);
  assert.equal(await startTopic("t1", tx(true), { from: ["waiting", "failed"], now: NOW }), true);
  assert.equal((saved[0] as WritingSettings).instructions, "New notes");
});
