import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiProvider } from "@sahan-sac/ai-core/providers";
import type { OutlineEntry } from "@sahan-sac/blog-kit/outline";
import type { WritingSectionRow, WritingSessionRow } from "@/lib/data/writing";

import { planOutline, type PlanDeps } from "./core";

const NOW = new Date("2026-12-23T10:00:00Z");

function section(id: string, heading: string, position: number): WritingSectionRow {
  return { id, sessionId: "s1", position, heading, notes: "", state: "waiting", html: "", summary: "", writtenBy: null, error: null, version: 1, updatedAt: NOW };
}

function session(over: Partial<WritingSessionRow> = {}): WritingSessionRow {
  return {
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
    sections: [],
    ...over,
  };
}

/** One stored session and one fake model; `whilePlanning` runs while the model is answering. */
function world({ stored = session(), whilePlanning }: { stored?: WritingSessionRow | null; whilePlanning?: (current: WritingSessionRow) => WritingSessionRow | null } = {}) {
  let current = stored;
  const prompts: string[] = [];
  const purposes: string[] = [];
  const provider: AiProvider = {
    name: "fake",
    model: "fake-1",
    generate: async (prompt) => {
      prompts.push(prompt.user);
      if (whilePlanning && current) current = whilePlanning(current);
      return { ok: true, text: JSON.stringify({ sections: [{ heading: "Planned", notes: "n" }] }) };
    },
  };
  const deps: PlanDeps = {
    find: async () => current,
    saveOutline: async (before, entries: readonly OutlineEntry[]) => {
      if (!current || current.version !== before.version) return null;
      current = { ...current, version: current.version + 1, sections: entries.map((entry, i) => ({ ...section(`n${i}`, entry.heading, i), notes: entry.notes })) };
      return current;
    },
    step: async (_session, run) => ({
      status: "ok",
      value: await run({ sourcesText: "Work: Ceylon Moss", ai: { providers: [provider], record: (report) => void purposes.push(report.purpose) } }),
      mentions: () => [],
    }),
  };
  return { deps, prompts, purposes, stored: () => current };
}

test("planning saves the Outline on the session", async () => {
  const w = world();
  const result = await planOutline("s1", w.deps);
  assert.equal(result.status, "planned");
  assert.deepEqual(w.stored()?.sections.map(({ heading, notes }) => [heading, notes]), [["Planned", "n"]]);
  assert.equal(w.stored()?.version, 4);
});

test("the prompt carries the brief and the sources text", async () => {
  const w = world();
  await planOutline("s1", w.deps);
  assert.match(w.prompts[0]!, /Race conditions/);
  assert.match(w.prompts[0]!, /Ceylon Moss/);
});

test("an Outline changed during planning is kept and the plan is returned to ask about", async () => {
  const w = world({ whilePlanning: (current) => ({ ...current, version: 4, sections: [section("a", "Mine", 0)] }) });
  const result = await planOutline("s1", w.deps);
  assert.equal(result.status, "changed");
  assert.deepEqual(result.status === "changed" && result.proposal, [{ heading: "Planned", notes: "n" }]);
  assert.equal(result.status === "changed" && result.session.version, 4);
  assert.deepEqual(w.stored()?.sections.map((each) => each.heading), ["Mine"]);
});

test("a page that shows an older Outline does not spend a model call", async () => {
  const w = world();
  const result = await planOutline("s1", w.deps, { expectedVersion: 2 });
  assert.equal(result.status, "stale");
  assert.equal(w.prompts.length, 0);
});

test("a deleted session, before or during planning, reports gone", async () => {
  assert.equal((await planOutline("s1", world({ stored: null }).deps)).status, "gone");
  assert.equal((await planOutline("s1", world({ whilePlanning: () => null }).deps)).status, "gone");
});

test("sources that changed since the preview stop the plan and come back to be read", async () => {
  const w = world();
  const preview = { text: "New", digest: "d", items: [], dropped: [] };
  const result = await planOutline("s1", { ...w.deps, step: async () => ({ status: "sources", preview }) });
  assert.deepEqual(result, { status: "sources", preview });
  assert.equal(w.prompts.length, 0);
  assert.equal(w.stored()?.version, 3);
});

test("without a usable model nothing is asked or saved", async () => {
  const w = world();
  const result = await planOutline("s1", { ...w.deps, step: async () => ({ status: "refused", error: "No AI provider." }) });
  assert.equal(result.status, "failed");
  assert.equal(w.stored()?.version, 3);
});

test("the Purpose is blog-steps unless the caller names another", async () => {
  const w = world();
  await planOutline("s1", w.deps);
  await planOutline("s1", w.deps, { purpose: "blog-queue" });
  assert.deepEqual(w.purposes, ["blog-steps", "blog-queue"]);
});
