import assert from "node:assert/strict";
import { test } from "node:test";

import { PGlite } from "@electric-sql/pglite";
import { Prisma } from "@prisma/client";

import { blogTopicRepo } from "./blog-topics";
import type { DbClient } from "./client";
import { table } from "./raw";

// The move's SQL runs on PGlite (real Postgres); the rest records its calls.
async function moveWorld() {
  const topics = table("blog_topics").sql;
  const pg = new PGlite();
  await pg.exec(`CREATE SCHEMA IF NOT EXISTS ${topics.split(".")[0]};
    CREATE TABLE ${topics} ("id" text PRIMARY KEY, "position" integer NOT NULL);
    INSERT INTO ${topics} VALUES ('a', 0), ('b', 1), ('c', 1), ('d', 7);`);
  const run = (strings: TemplateStringsArray, values: unknown[]) => {
    const statement = Prisma.sql(strings, ...(values as string[]));
    return pg.query<{ id: string }>(statement.text, statement.values);
  };
  const ids = async () => (await pg.query<{ id: string }>(`SELECT "id" FROM ${topics} ORDER BY "position", "id"`)).rows;
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => (await run(strings, values)).rows,
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => (await run(strings, values)).affectedRows,
    blogTopic: { findMany: ids },
  } as unknown as DbClient;
  return { repo: blogTopicRepo(client), order: async () => (await ids()).map((row) => row.id).join("") };
}

test("a move puts the topic before another one or last, also when positions were equal", async () => {
  const { repo, order } = await moveWorld();
  assert.equal(await repo.move("d", "a"), true);
  assert.equal(await order(), "dabc");
  assert.equal(await repo.move("d", null), true);
  assert.equal(await order(), "abcd");
  assert.equal(await repo.move("a", "c"), true);
  assert.equal(await order(), "bacd");
  assert.equal(await repo.move("a", "a"), false);
  assert.equal(await repo.move("a", "gone"), false);
  assert.equal(await repo.move("gone", null), false);
  assert.equal(await order(), "bacd");
});

function recorder(count = 1) {
  const calls: Array<{ on: string; args: { where?: unknown; data?: unknown } }> = [];
  const record = (on: string) => async (args: { where?: unknown; data?: unknown }) => (calls.push({ on, args }), { count });
  const client = {
    blogTopic: { updateMany: record("topic.updateMany"), deleteMany: record("topic.deleteMany") },
    blogWritingSession: { updateMany: record("session.updateMany") },
  } as unknown as DbClient;
  return { repo: blogTopicRepo(client), calls };
}

test("starting, finishing and failing are single conditional updates", async () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const { repo, calls } = recorder();
  assert.equal(await repo.start("t", ["waiting"], now), true);
  assert.equal(await repo.finish("t", "p"), true);
  assert.equal(await repo.fail("t", "why"), true);
  assert.deepEqual(calls.map(({ args }) => args.where), [
    { id: "t", state: { in: ["waiting"] } },
    { id: "t", state: "writing", postId: null },
    { id: "t", state: "writing" },
  ]);
  assert.equal(await recorder(0).repo.start("t", ["waiting"], now), false);
});

test("removing a topic keeps the writing session of a draft it became", async () => {
  const { repo, calls } = recorder();
  await repo.delete("t");
  assert.deepEqual(calls.map(({ on }) => on), ["session.updateMany", "topic.deleteMany"]);
  assert.deepEqual(calls[0]!.args, { where: { topicId: "t", postId: { not: null } }, data: { topicId: null } });
});

test("a UTC day takes one scheduled start", async () => {
  const days = new Set<string>();
  const calls: unknown[] = [];
  const client = {
    blogTopicStart: {
      createMany: async (args: { data: Array<{ day: Date }>; skipDuplicates?: boolean }) => {
        calls.push(args);
        const day = args.data[0]!.day.toISOString();
        const count = days.has(day) ? 0 : 1;
        days.add(day);
        return { count };
      },
    },
  } as unknown as DbClient;
  const repo = blogTopicRepo(client);
  const day = new Date("2026-12-23T00:00:00Z");
  assert.equal(await repo.claimDay(day, "a"), true);
  assert.equal(await repo.claimDay(day, "b"), false);
  assert.deepEqual(calls[0], { data: [{ day, topicId: "a" }], skipDuplicates: true });
});
