import assert from "node:assert/strict";
import { test } from "node:test";

import type { KnowledgeMatch } from "@/lib/data/knowledge";

import type { EmbedResult, VoyageFailure, VoyageUnavailable } from "./client";
import { voyageSearch, type VoyageSearchDeps } from "./search";

const match = (id: string, rank: number): KnowledgeMatch => ({ id, kind: "work", refId: id, part: 0, title: id, text: id, url: null, core: false, blockedReason: null, updatedAt: new Date(0), rank });

function fake({ answer, ready = 3, unavailable = null }: { answer?: EmbedResult; ready?: number; unavailable?: VoyageUnavailable | null } = {}) {
  const state = { sent: [] as string[][], time: 0 };
  const cooldownUntil = new Map<string, number>();
  const deps: VoyageSearchDeps = {
    embed: async (texts) => {
      state.sent.push([...texts]);
      return answer ?? { ok: true, vectors: texts.map((_, index) => [index]) };
    },
    unavailable: async () => unavailable,
    vectors: {
      embeddedCount: async () => ({ total: 3, ready }),
      nearest: async (_model, [which]) => (which === 0 ? [match("close", 0.7), match("unrelated", 0.1)] : [match("earlier", 0.6)]),
    },
    health: { cooldownUntil },
    now: () => state.time,
    timeoutMs: 5_000,
  };
  return { state, deps };
}
const noteOf = async (question: string, deps: VoyageSearchDeps) => {
  const answer = await voyageSearch(question, [], 10, deps);
  return answer.ok ? null : answer.note;
};

test("only parts close enough to the question count, and the turns are searched apart", async () => {
  const { state, deps } = fake();
  const first = await voyageSearch("Which clinics?", [], 10, deps);
  assert.deepEqual(first.ok && [first.own.map((part) => part.id), first.around], [["close"], []]);
  const next = await voyageSearch("And the price?", [{ role: "user", content: "Which clinics?" }], 10, deps);
  assert.deepEqual(next.ok && next.around.map((part) => part.id), ["earlier"]);
  assert.deepEqual(state.sent, [["Which clinics?"], ["And the price?", "And the price?\nWhich clinics?"]]);
});

test("a question with a secret or a personal detail is never sent", async () => {
  const { state, deps } = fake();
  for (const question of [`Is sk-${"a1B2".repeat(12)} valid?`, "Write to nimal@example.lk about apps", "Call +94 77 123 4567 about apps", "My name is Nimal, can you build apps?"]) {
    assert.match((await noteOf(question, deps))!, /personal details/);
  }
  assert.equal(state.sent.length, 0);
});

test("an earlier turn with a personal detail is left out, and the question is still searched", async () => {
  const { state, deps } = fake();
  await voyageSearch("And mobile?", [{ role: "user", content: "I am at nimal@example.lk" }, { role: "assistant", content: "Web apps, yes." }], 10, deps);
  assert.deepEqual(state.sent, [["And mobile?", "And mobile?\nWeb apps, yes."]]);
});

test("without any current vector nothing is sent, and the note names the real reason", async () => {
  for (const [unavailable, note] of [[null, /prepared/], ["no_key", /no key/], ["not_allowed", /not allowed/]] as const) {
    const { state, deps } = fake({ ready: 0, unavailable });
    assert.match((await noteOf("Which clinics?", deps))!, note);
    assert.equal(state.sent.length, 0);
  }
});

test("a slow or failed Voyage rests, so the next visitors do not wait for it", async () => {
  for (const [reason, seconds] of [["timed_out", 60], ["failed", 60], ["bad_reply", 60], ["rate_limited", 60], ["rejected", 600]] as [VoyageFailure, number][]) {
    const { state, deps } = fake({ answer: { ok: false, reason } });
    assert.ok(await noteOf("Which clinics?", deps));
    state.time = seconds * 1000 - 1;
    assert.match((await noteOf("Which clinics?", deps))!, /resting/);
    assert.equal(state.sent.length, 1, reason);
    state.time += 1;
    await noteOf("Which clinics?", deps);
    assert.equal(state.sent.length, 2, reason);
  }
});

test("a reached limit or a missing permission is asked again each time: nothing was sent, so nothing is ill", async () => {
  for (const [reason, note] of [["limit_reached", /strict limit/], ["not_allowed", /not allowed/]] as [VoyageFailure, RegExp][]) {
    const { state, deps } = fake({ answer: { ok: false, reason } });
    assert.match((await noteOf("Which clinics?", deps))!, note);
    assert.match((await noteOf("Which clinics?", deps))!, note);
    assert.equal(state.sent.length, 2);
  }
});

test("a reply without the question's vector, and a database error, give a note and never throw", async () => {
  assert.match((await noteOf("Which clinics?", fake({ answer: { ok: true, vectors: [null, [1]] } }).deps))!, /not usable/);
  const { deps } = fake();
  assert.ok(await noteOf("Which clinics?", { ...deps, vectors: { ...deps.vectors, nearest: async () => { throw new Error("db"); } } }));
});

test("the whole search is given up at its time limit, whatever part of it is slow", async () => {
  const { deps } = fake();
  const slow = () => new Promise<never>(() => {});
  assert.match((await noteOf("Which clinics?", { ...deps, timeoutMs: 5, embed: slow }))!, /too long/);
  assert.match((await noteOf("Which clinics?", { ...deps, timeoutMs: 5, vectors: { ...deps.vectors, nearest: slow } }))!, /too long/);
});
