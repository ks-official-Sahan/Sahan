import assert from "node:assert/strict";
import { test } from "node:test";

import type { DbClient } from "./client";
import { writingRepo } from "./writing";

type Where = Record<string, unknown>;

/** Records the calls; `counts` are the updateMany results in order. */
function fakeClient({ counts, sections = [], version = 1 }: { counts: number[]; sections?: Array<{ id: string; position: number; heading: string; notes: string }>; version?: number }) {
  const calls: Array<{ on: string; args: { where?: Where; data?: unknown } }> = [];
  const record = (on: string, result: (args: { where?: Where }) => unknown) => async (args: { where?: Where; data?: unknown }) => {
    calls.push({ on, args });
    return result(args);
  };
  const client = {
    blogWritingSession: {
      updateMany: record("session.updateMany", () => ({ count: counts.shift() ?? 0 })),
      findUnique: record("session.findUnique", () => ({ id: "s", version, tone: "Casual", length: "Long", model: { bad: true }, sources: "bad", sections: [] })),
    },
    blogWritingSection: {
      findMany: record("section.findMany", () => sections),
      deleteMany: record("section.deleteMany", () => ({ count: 0 })),
      createMany: record("section.createMany", () => ({ count: 0 })),
      update: record("section.update", () => ({})),
      updateMany: record("section.updateMany", () => ({ count: counts.shift() ?? 0 })),
    },
  } as unknown as DbClient;
  return { repo: writingRepo(client), calls, on: (name: string) => calls.filter((call) => call.on === name).map((call) => call.args) };
}

const CLAIM = { sessionId: "s", sectionId: "a", token: "t" };
const TEXT = { ...CLAIM, sessionVersion: 1, sectionVersion: 2, html: "<p>x</p>", summary: "x", writtenBy: "p/m" };

test("an Outline saved from an older version writes nothing", async () => {
  const { repo, calls } = fakeClient({ counts: [0] });
  assert.equal(await repo.saveOutline("s", 3, [{ heading: "H", notes: "" }]), null);
  assert.deepEqual(calls.map((call) => call.on), ["session.updateMany"]);
  assert.deepEqual(calls[0]!.args.where, { id: "s", version: 3 });
});

test("saving an Outline keeps known sections, adds new ones and deletes the rest", async () => {
  const { repo, on } = fakeClient({
    counts: [1],
    sections: [
      { id: "a", position: 0, heading: "A", notes: "" },
      { id: "b", position: 1, heading: "B", notes: "" },
      { id: "c", position: 2, heading: "C", notes: "" },
    ],
  });
  await repo.saveOutline("s", 1, [
    { id: "b", heading: "B", notes: "" },
    { id: "a", heading: "A2", notes: "" },
    { id: "foreign", heading: "New", notes: "n" },
  ]);
  assert.deepEqual(on("section.deleteMany")[0]!.where, { sessionId: "s", id: { notIn: ["b", "a"] } });
  assert.deepEqual(on("section.createMany")[0]!.data, [{ sessionId: "s", heading: "New", notes: "n", position: 2 }]);
  assert.deepEqual(on("section.update").map(({ where, data }) => ({ where, data })), [
    { where: { id: "b" }, data: { heading: "B", notes: "", position: 0 } },
    { where: { id: "a" }, data: { heading: "A2", notes: "", position: 1, version: { increment: 1 } } },
  ]);
});

test("a claim is one conditional update that an expired claim does not block", async () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const until = new Date("2026-12-23T10:01:30Z");
  const taken = fakeClient({ counts: [0] });
  assert.equal(await taken.repo.claim(CLAIM, now, until), null);
  assert.equal(taken.calls.length, 1);
  assert.deepEqual(taken.calls[0]!.args.where, { id: "s", sections: { some: { id: "a" } }, OR: [{ claimUntil: null }, { claimUntil: { lt: now } }] });
  assert.equal((await fakeClient({ counts: [1] }).repo.claim(CLAIM, now, until))?.id, "s");
});

test("a finished text is saved only by the claim's holder and only over what it was written for", async () => {
  assert.equal(await fakeClient({ counts: [0] }).repo.saveSection(TEXT), "lost");
  assert.equal(await fakeClient({ counts: [1], version: 2 }).repo.saveSection(TEXT), "changed");
  assert.equal(await fakeClient({ counts: [1, 0] }).repo.saveSection(TEXT), "changed");
  assert.equal(await fakeClient({ counts: [1, 1] }).repo.saveSection(TEXT), "saved");
});

test("a failure leaves a finished section done", async () => {
  const { repo, on } = fakeClient({ counts: [1, 1, 0] });
  assert.equal(await repo.failSection(CLAIM, "busy"), true);
  assert.deepEqual(on("section.updateMany").map(({ data }) => data), [{ error: "busy" }, { state: "failed" }]);
  assert.deepEqual(on("section.updateMany")[1]!.where, { id: "a", sessionId: "s", state: { not: "done" } });
  assert.equal(await fakeClient({ counts: [0] }).repo.failSection(CLAIM, "busy"), false);
});

test("stored JSON that no longer parses reads as no model and a private source, never as no sources", async () => {
  const row = await fakeClient({ counts: [] }).repo.find("s");
  assert.equal(row?.model, null);
  assert.deepEqual(row?.sources, [{ kind: "unpublishedPost", id: "unreadable" }]);
});
