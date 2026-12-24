import assert from "node:assert/strict";
import { test } from "node:test";

import { PGlite } from "@electric-sql/pglite";
import { Prisma } from "@prisma/client";

import { chatRepo } from "./chat";
import type { DbClient } from "./client";
import { draftAnswerRepo } from "./draft-answers";
import { table } from "./raw";

function recorder() {
  const sql: Prisma.Sql[] = [];
  const calls: unknown[] = [];
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => (sql.push(Prisma.sql(strings, ...values)), []),
    chatMessage: { updateManyAndReturn: async (args: unknown) => (calls.push(args), [{ id: "r1" }]) },
  } as unknown as DbClient;
  return { sql, calls, client };
}

test("a reply is claimed only while nobody has used it", async () => {
  const { calls, client } = recorder();
  const at = new Date();
  assert.deepEqual(await chatRepo(client).claimReviewed(["r1", "r2"], at), ["r1"]);
  assert.deepEqual(calls, [{ where: { id: { in: ["r1", "r2"] }, reviewedAt: null }, data: { reviewedAt: at }, select: { id: true } }]);
});

test("the weekly read is one bounded query over this app's table", async () => {
  const { sql, client } = recorder();
  await chatRepo(client).unreviewedReplies(200);
  assert.equal(sql.length, 1);
  assert.match(sql[0].sql, /"reviewedAt" IS NULL AND \(r\."answered" = false OR r\."rating" = -1\)/);
  assert.match(sql[0].sql, /"\w+"\."chat_messages"/);
  assert.match(sql[0].sql, /ORDER BY r\."createdAt" DESC/);
  assert.match(sql[0].sql, /COALESCE\(s\."ipHash", r\."sessionId"\) AS "person"/);
  assert.deepEqual(sql[0].values, [200]);
});

// Runs on PGlite (real Postgres), so the join and the order are executed, not only read.
test("the weekly read gives the newest replies first, with one person for two conversations from one address", async () => {
  const sessions = table("chat_sessions").sql;
  const messages = table("chat_messages").sql;
  const pg = new PGlite();
  await pg.exec(`CREATE SCHEMA ${sessions.split(".")[0]};
    CREATE TABLE ${sessions} ("sessionId" text, "ipHash" text);
    CREATE TABLE ${messages} ("id" text, "sessionId" text, "role" text, "content" text, "createdAt" timestamp, "reviewedAt" timestamp, "answered" boolean, "rating" int);
    INSERT INTO ${sessions} VALUES ('s1', 'ip'), ('s2', 'ip'), ('s3', NULL);
    INSERT INTO ${messages} VALUES
      ('q1', 's1', 'user', 'first', '2026-01-01', NULL, NULL, NULL), ('r1', 's1', 'assistant', '', '2026-01-02', NULL, false, NULL),
      ('q2', 's2', 'user', 'second', '2026-01-03', NULL, NULL, NULL), ('r2', 's2', 'assistant', '', '2026-01-04', NULL, true, -1),
      ('q3', 's3', 'user', 'third', '2026-01-05', NULL, NULL, NULL), ('r3', 's3', 'assistant', '', '2026-01-06', NULL, false, NULL),
      ('r4', 's3', 'assistant', '', '2026-01-07', NULL, true, NULL)`);
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = Prisma.sql(strings, ...values);
      return (await pg.query(query.text, query.values)).rows;
    },
  } as unknown as DbClient;
  assert.deepEqual(await chatRepo(client).unreviewedReplies(2), [
    { id: "r3", person: "s3", question: "third" },
    { id: "r2", person: "ip", question: "second" },
  ]);
  assert.deepEqual((await chatRepo(client).unreviewedReplies(9)).map((row) => row.person), ["s3", "ip", "ip"]);
  await pg.close();
});

test("adding people to a group is one atomic statement that leaves updatedAt alone", async () => {
  const { sql, client } = recorder();
  assert.equal(await draftAnswerRepo(client).addAsks("app build", 3), null);
  assert.match(sql[0].sql, /SET "askCount" = "askCount" \+ \?/);
  assert.doesNotMatch(sql[0].sql, /updatedAt/);
  assert.deepEqual(sql[0].values, [3, "app build"]);
});
