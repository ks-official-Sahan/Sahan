import assert from "node:assert/strict";
import { test } from "node:test";

import { Prisma } from "@prisma/client";

import { chatRepo } from "./chat";
import type { DbClient } from "./client";
import { draftAnswerRepo } from "./draft-answers";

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

test("adding people to a group is one atomic statement that leaves updatedAt alone", async () => {
  const { sql, client } = recorder();
  assert.equal(await draftAnswerRepo(client).addAsks("app build", 3), null);
  assert.match(sql[0].sql, /SET "askCount" = "askCount" \+ \?/);
  assert.doesNotMatch(sql[0].sql, /updatedAt/);
  assert.deepEqual(sql[0].values, [3, "app build"]);
});
