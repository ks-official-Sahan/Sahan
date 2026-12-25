import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "@prisma/client";

import { knowledgeRepo } from "./knowledge";

/** A client that records raw SQL and model calls. */
function recorder() {
  const sql: Array<{ text: string; values: unknown[] }> = [];
  const calls: Array<{ method: string; args: unknown }> = [];
  const flat = (strings: TemplateStringsArray, values: unknown[]): { text: string; values: unknown[] } => {
    const out: unknown[] = [];
    const text = strings.reduce((all, piece, index) => {
      if (index === 0) return piece;
      const value = values[index - 1] as Prisma.Sql | unknown;
      if (value && typeof value === "object" && "strings" in value) {
        const nested = value as Prisma.Sql;
        const inner = flat(nested.strings as unknown as TemplateStringsArray, nested.values);
        out.push(...inner.values);
        return all + inner.text + piece;
      }
      out.push(value);
      return `${all}?${piece}`;
    }, "");
    return { text, values: out };
  };
  const raw = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    sql.push(flat(strings, values));
    return [];
  };
  const model = new Proxy({}, { get: (_, method: string) => async (args: unknown) => (calls.push({ method, args }), { count: 1 }) });
  return { sql, calls, client: { $queryRaw: raw, $executeRaw: raw, knowledgePart: model, trainingSource: model } as never };
}

test("search uses the indexed expression, matches any word and leaves blocked parts out", async () => {
  const { sql, client } = recorder();
  await knowledgeRepo(client).search("Which mobile apps & sites?'; DROP TABLE x", 5);
  assert.ok(sql[0].text.includes(`to_tsvector('english'::regconfig, "title" || ' ' || "text")`));
  assert.ok(sql[0].text.includes(`"blockedReason" IS NULL`));
  assert.ok(sql[0].values.includes("mobile or apps or sites or drop or table"));
});

test("search without a searchable word asks nothing", async () => {
  const { sql, client } = recorder();
  assert.deepEqual(await knowledgeRepo(client).search("what is the ?", 5), []);
  assert.equal(sql.length, 0);
});

test("replace drops parts past the new end and overwrites the others in one statement", async () => {
  const { sql, calls, client } = recorder();
  const part = { part: 0, title: "T", text: "Body", url: null, core: false, hash: "h", blockedReason: null };
  await knowledgeRepo(client).replace("work", [{ refId: "a", parts: [part, { ...part, part: 1 }] }, { refId: "b", parts: [part] }]);
  assert.deepEqual(calls, [{ method: "deleteMany", args: { where: { kind: "work", OR: [{ refId: "a", part: { gte: 2 } }, { refId: "b", part: { gte: 1 } }] } } }]);
  assert.equal(sql.length, 1);
  assert.match(sql[0].text, /ON CONFLICT \("kind", "refId", "part"\) DO UPDATE/);
});

test("saveEmbeddings writes only while the text is still the one that was embedded", async () => {
  const { calls, client } = recorder();
  assert.equal(await knowledgeRepo(client).saveEmbeddings("m", [{ id: "1", hash: "h", embedding: [0.1] }]), 1);
  assert.deepEqual(calls[0].args, { where: { id: "1", hash: "h", blockedReason: null }, data: { embedding: [0.1], embeddingModel: "m", embeddedHash: "h" } });
});

test("setIncluded writes any number of choices in two statements", async () => {
  const { calls, client } = recorder();
  await knowledgeRepo(client).setIncluded({ kind: "feedback", refIds: ["a", "b"], included: true, userId: "u" });
  assert.deepEqual(calls, [
    { method: "updateMany", args: { where: { kind: "feedback", refId: { in: ["a", "b"] } }, data: { included: true, createdById: "u" } } },
    { method: "createMany", args: { data: ["a", "b"].map((refId) => ({ kind: "feedback", refId, included: true, createdById: "u" })), skipDuplicates: true } },
  ]);
});

test("only usable parts with a vector of this model and this text count as ready", async () => {
  const { sql, client } = recorder();
  await knowledgeRepo(client).embeddedCount("m");
  assert.ok(sql[0].text.includes(`"embeddedHash" = "hash" AND "embeddingModel" =`));
  assert.ok(sql[0].text.includes(`"blockedReason" IS NULL`));
  assert.ok(sql[0].values.includes("m"));
});

test("the closest parts: only usable ones with a vector of this model and this text", async () => {
  const { sql, client } = recorder();
  await knowledgeRepo(client).nearest("m", [0.5, -1e-7], 5);
  assert.ok(sql[0].text.includes(`"blockedReason" IS NULL AND "embeddedHash" = "hash" AND "embeddingModel" = ?`));
  assert.deepEqual(sql[0].values.slice(0, 1), ["{0.5,-1e-7}"]);
  assert.ok(sql[0].values.includes("m") && sql[0].values.includes(5));
});
