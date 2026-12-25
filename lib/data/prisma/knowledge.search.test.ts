import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

import { Prisma } from "@prisma/client";

import type { DbClient } from "./client";
import { knowledgeRepo } from "./knowledge";

// The Knowledge search on real Postgres (ticket #166). Runs only when STRICT_PG_URL names a throwaway
// local database, like ai-strict.concurrency.test.ts; otherwise it is skipped. Nothing reads DATABASE_URL.

const URL_ = process.env.STRICT_PG_URL;
const skip = URL_ ? false : "STRICT_PG_URL not set";
const require = createRequire(new URL("../../../packages/auth-kit/package.json", import.meta.url));

type Row = Record<string, unknown>;
let pool: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Row[] }>; end: () => Promise<void> };
const sent: Prisma.Sql[] = [];
const client = {
  $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = Prisma.sql(strings, ...values);
    sent.push(sql);
    return (await pool.query(sql.text, sql.values)).rows;
  },
} as unknown as DbClient;

before(async () => {
  if (!URL_) return;
  const { Pool } = require("pg") as { Pool: new (options: object) => typeof pool };
  // One connection, so that SET below holds for the EXPLAIN.
  pool = new Pool({ connectionString: URL_, max: 1, options: "-c search_path=sahan" });
  const migration = readFileSync(new URL("../../../prisma/migrations/20261223150000_chatbot_knowledge/migration.sql", import.meta.url), "utf8");
  const statement = (start: string) => {
    const at = migration.indexOf(start);
    assert.ok(at >= 0, start);
    return migration.slice(at, migration.indexOf(";", at) + 1);
  };
  await pool.query('CREATE SCHEMA IF NOT EXISTS "sahan"');
  await pool.query("DROP TABLE IF EXISTS knowledge_parts");
  await pool.query(statement('CREATE TABLE "knowledge_parts"'));
  await pool.query(statement('CREATE INDEX "knowledge_parts_search_idx"'));
  const add = (id: string, title: string, text: string, blocked: string | null = null) =>
    pool.query(`INSERT INTO knowledge_parts ("id", "kind", "refId", "title", "text", "hash", "blockedReason", "updatedAt") VALUES ($1, 'work', $1, $2, $3, 'h', $4, now())`, [id, title, text, blocked]);
  await add("shop", "Harbour Shop", "Work: Harbour Shop. Inventory for mobile sellers.");
  await add("clinic", "Clinic", "Work: Clinic. Appointments and mobile reminders for a mobile clinic.");
  await add("hidden", "Clinic secret", "", "blocked");
});

after(async () => {
  if (URL_) await pool.end();
});

const search = async (text: string) => (await knowledgeRepo(client).search(text, 10)).map((part) => part.id);

test("any word matches, forms of a word too, best first, blocked parts never", { skip }, async () => {
  assert.deepEqual(await search("Which clinics have appointments, or a shop?"), ["clinic", "shop"]);
  assert.deepEqual(await search("reminder"), ["clinic"]);
  assert.deepEqual(await search("pizza"), []);
  assert.deepEqual(await search("What about the?"), []);
});

test("search syntax in a question is only words", { skip }, async () => {
  assert.deepEqual(await search(`-clinic "harbour' & | !shop:*`), await search("clinic harbour shop"));
});

test("one query, and it can use the index", { skip }, async () => {
  sent.length = 0;
  await search("appointments");
  assert.equal(sent.length, 1);
  // Three rows are always read faster without an index, so that way is closed.
  await pool.query("SET enable_seqscan = off");
  const plan = (await pool.query(`EXPLAIN ${sent[0].text}`, sent[0].values)).rows.map((line) => String(line["QUERY PLAN"])).join("\n");
  await pool.query("RESET enable_seqscan");
  assert.match(plan, /knowledge_parts_search_idx/);
});

test("closest first, and never a blocked part, an older text or another model", { skip }, async () => {
  const add = (id: string, vector: string, { embeddedHash = "h", model = "m", blocked = null as string | null } = {}) =>
    pool.query(
      `INSERT INTO knowledge_parts ("id", "kind", "refId", "title", "text", "hash", "blockedReason", "embedding", "embeddingModel", "embeddedHash", "updatedAt") VALUES ($1, 'post', $1, $1, 'zebra', 'h', $2, $3::real[], $4, $5, now())`,
      [id, blocked, vector, model, embeddedHash],
    );
  await add("near", "{0.6,0.8}");
  await add("far", "{1,0}");
  await add("stale", "{0,1}", { embeddedHash: "old" });
  await add("other", "{0,1}", { model: "old" });
  await add("blocked", "{0,1}", { blocked: "blocked" });
  const found = await knowledgeRepo(client).nearest("m", [0, 1], 10);
  assert.deepEqual(found.map((part) => part.id), ["near", "far"]);
  assert.ok(Math.abs(found[0].rank - 0.8) < 1e-6);
  assert.deepEqual((await knowledgeRepo(client).nearest("m", [0, 1], 1)).map((part) => part.id), ["near"]);
  const models = new Map((await knowledgeRepo(client).search("zebra", 10)).map((part) => [part.id, part.vectorModel]));
  assert.deepEqual([models.get("near"), models.get("stale"), models.get("other")], ["m", null, "old"]);
});
