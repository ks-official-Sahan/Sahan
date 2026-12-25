import assert from "node:assert/strict";
import { test } from "node:test";

import type { EmbedResult, VoyageFailure } from "./client";
import { prepareKnowledge, type PrepareDeps } from "./prepare";

interface Part { id: string; title: string; text: string; hash: string }
const part = (id: string, text = "Body"): Part => ({ id, title: `T${id}`, text, hash: `h${id}` });

function fake(parts: Part[], answer: (texts: readonly string[], call: number) => EmbedResult = (texts) => ({ ok: true, vectors: texts.map(() => [1]) })) {
  const state = { waiting: [...parts], sent: [] as string[][], recorded: [] as (VoyageFailure | null)[], queries: 0, time: 0 };
  const deps: PrepareDeps = {
    unavailable: async () => null,
    knowledge: {
      toEmbed: async (_model, limit) => { state.queries += 1; return state.waiting.slice(0, limit); },
      saveEmbeddings: async (_model, rows) => {
        const saved = rows.filter((row) => state.waiting.some((p) => p.id === row.id && p.hash === row.hash));
        state.waiting = state.waiting.filter((p) => !saved.some((row) => row.id === p.id));
        return saved.length;
      },
    },
    embed: async (texts) => { state.sent.push([...texts]); return answer(texts, state.sent.length); },
    claim: async () => true,
    record: async (_at, reason) => void state.recorded.push(reason),
    now: () => state.time,
  };
  return { state, deps };
}

test("without Voyage nothing is read, sent or recorded", async () => {
  const { state, deps } = fake([part("1")]);
  assert.equal(await prepareKnowledge(0, { ...deps, unavailable: async () => "no_key" }), 0);
  assert.deepEqual([state.queries, state.sent, state.recorded], [0, [], []]);
});

test("nothing changed: nothing is sent", async () => {
  const { state, deps } = fake([]);
  assert.equal(await prepareKnowledge(0, deps), 0);
  assert.deepEqual([state.sent, state.recorded], [[], []]);
});

test("title and text go in small batches until every part is ready", async () => {
  const { state, deps } = fake(Array.from({ length: 12 }, (_, i) => part(String(i), "x".repeat(1500))));
  assert.equal(await prepareKnowledge(0, deps), 12);
  assert.ok(state.sent.length > 1);
  assert.ok(state.sent.every((texts) => texts.join("").length <= 8000));
  assert.match(state.sent[0][0], /^T0\nx/);
  assert.deepEqual(state.recorded, [null]);
});

test("a refusal stops the run, keeps what was saved, and the next run continues there", async () => {
  const parts = Array.from({ length: 8 }, (_, i) => part(String(i), "x".repeat(1500)));
  const { state, deps } = fake(parts, (texts, call) => (call === 2 ? { ok: false, reason: "limit_reached" } : { ok: true, vectors: texts.map(() => [1]) }));
  const first = await prepareKnowledge(0, deps);
  assert.ok(first > 0 && first < 8);
  assert.equal(state.sent.length, 2);
  assert.deepEqual(state.recorded, ["limit_reached"]);
  assert.equal(await prepareKnowledge(0, deps), 8 - first);
  assert.deepEqual(state.recorded, ["limit_reached", null]);
});

const refuse = (bad: (text: string) => boolean) => (texts: readonly string[]): EmbedResult =>
  texts.some(bad) ? { ok: false, reason: "rejected", textRefused: true } : { ok: true, vectors: texts.map(() => [1]) };

test("one text that Voyage refuses is skipped, and everything behind it is prepared", async () => {
  const { state, deps } = fake(Array.from({ length: 60 }, (_, i) => part(String(i))), refuse((text) => text.startsWith("T0\n")));
  assert.equal(await prepareKnowledge(0, deps), 59);
  assert.deepEqual(state.waiting.map((p) => p.id), ["0"]);
  assert.deepEqual(state.recorded, ["rejected"]);
  // Sent with its batch, then once alone.
  assert.equal(state.sent.filter((texts) => texts.includes("T0\nBody")).length, 2);
});

test("when every text is refused the run stops after a few", async () => {
  const { state, deps } = fake(Array.from({ length: 60 }, (_, i) => part(String(i))), refuse(() => true));
  assert.equal(await prepareKnowledge(0, deps), 0);
  assert.equal(state.sent.length, 11);
  assert.deepEqual(state.recorded, ["rejected"]);
});

test("a refused key, a strict limit or used-up time stops the parts sent one at a time", async () => {
  const parts = Array.from({ length: 5 }, (_, i) => part(String(i)));
  const key = fake(parts, () => ({ ok: false, reason: "rejected" }));
  await prepareKnowledge(0, key.deps);
  assert.equal(key.state.sent.length, 1);

  const limit = fake(parts, (_texts, call) => (call === 1 ? { ok: false, reason: "rejected", textRefused: true } : { ok: false, reason: "limit_reached" }));
  await prepareKnowledge(0, limit.deps);
  assert.equal(limit.state.sent.length, 2);
  assert.deepEqual(limit.state.recorded, ["limit_reached"]);

  const slow = fake(parts, () => { slow.state.time += 20_000; return { ok: false, reason: "rejected", textRefused: true }; });
  await prepareKnowledge(0, slow.deps);
  assert.equal(slow.state.sent.length, 2);
});

test("a partial reply saves its good vectors and does not ask again in the same run", async () => {
  const { state, deps } = fake([part("1"), part("2")], () => ({ ok: true, vectors: [[1], null] }));
  assert.equal(await prepareKnowledge(0, deps), 1);
  assert.equal(state.sent.length, 1);
  assert.deepEqual(state.waiting.map((p) => p.id), ["2"]);
  assert.deepEqual(state.recorded, ["bad_reply"]);
});

test("a part that changed while Voyage answered is not saved", async () => {
  const { state, deps } = fake([part("1")], (texts, call) => {
    if (call === 1) state.waiting = [{ ...part("1", "New"), hash: "new" }];
    return { ok: true, vectors: texts.map(() => [1]) };
  });
  assert.equal(await prepareKnowledge(0, deps), 1);
  assert.deepEqual(state.sent, [["T1\nBody"], ["T1\nNew"]]);
});

test("a second run at the same time sends nothing", async () => {
  const { state, deps } = fake([part("1")]);
  assert.equal(await prepareKnowledge(0, { ...deps, claim: async () => false }), 0);
  assert.deepEqual([state.sent, state.recorded], [[], []]);
});

test("no request starts once the time is used", async () => {
  const { state, deps } = fake(Array.from({ length: 12 }, (_, i) => part(String(i), "x".repeat(1500))), (texts) => {
    state.time += 20_000;
    return { ok: true, vectors: texts.map(() => [1]) };
  });
  await prepareKnowledge(0, deps);
  assert.equal(state.sent.length, 2);
  await prepareKnowledge(-1_000_000, deps);
  assert.equal(state.sent.length, 2);
});

test("a database error does not reach the caller", async () => {
  const { deps } = fake([part("1")]);
  assert.equal(await prepareKnowledge(0, { ...deps, claim: async () => { throw new Error("row: secret"); } }), 0);
});
