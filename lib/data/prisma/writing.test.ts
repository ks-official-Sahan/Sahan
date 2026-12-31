import assert from "node:assert/strict";
import { test } from "node:test";

import { PGlite } from "@electric-sql/pglite";
import { Prisma } from "@prisma/client";

import type { DbClient } from "./client";
import { table } from "./raw";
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
      updateMany: record("section.updateMany", () => ({ count: counts.shift() ?? 0 })),
    },
    $executeRaw: async () => void calls.push({ on: "section.updates", args: {} }),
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
  assert.equal(on("section.updates").length, 1, "one statement for every changed section");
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

test("the one update moves and rewords each kept section, and raises the version of the reworded ones only", async () => {
  const sections = table("blog_writing_sections").sql;
  const pg = new PGlite();
  await pg.exec(`CREATE SCHEMA IF NOT EXISTS ${sections.split(".")[0]};
    CREATE TABLE ${sections} ("id" text PRIMARY KEY, "heading" text, "notes" text, "position" integer, "version" integer DEFAULT 1, "updatedAt" timestamp(3));
    INSERT INTO ${sections} VALUES ('a', 'A', '', 0), ('b', 'B', '', 1), ('c', 'C', '', 2);`);
  const stored = [["a", "A"], ["b", "B"], ["c", "C"]].map(([id, heading], position) => ({ id, heading, notes: "", position }));
  const client = {
    blogWritingSession: { updateMany: async () => ({ count: 1 }), findUnique: async () => null },
    blogWritingSection: { findMany: async () => stored, deleteMany: async () => ({ count: 0 }) },
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const statement = Prisma.sql(strings, ...(values as string[]));
      return (await pg.query(statement.text, statement.values)).affectedRows;
    },
  } as unknown as DbClient;
  await writingRepo(client).saveOutline("s", 1, [
    { id: "b", heading: "B", notes: "" },
    { id: "a", heading: "A2", notes: "it's" },
    { id: "c", heading: "C", notes: "" },
  ]);
  const { rows } = await pg.query(`SELECT "id", "heading", "notes", "position", "version", "updatedAt" IS NOT NULL AS touched FROM ${sections} ORDER BY "position"`);
  assert.deepEqual(rows, [
    { id: "b", heading: "B", notes: "", position: 0, version: 1, touched: true },
    { id: "a", heading: "A2", notes: "it's", position: 1, version: 2, touched: true },
    { id: "c", heading: "C", notes: "", position: 2, version: 1, touched: false },
  ]);
});
