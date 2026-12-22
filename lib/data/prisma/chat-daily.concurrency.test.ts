import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";

import { Prisma } from "@prisma/client";

import { chatDailyRepo } from "./chat-daily";
import type { DbClient } from "./client";

// Simultaneous replies at the daily limit (ticket #169), on real Postgres row locking. Runs only when
// STRICT_PG_URL names a throwaway local database, like ai-strict.concurrency.test.ts. Nothing reads DATABASE_URL.

const URL_ = process.env.STRICT_PG_URL;
const skip = URL_ ? false : "STRICT_PG_URL not set";
const require = createRequire(new URL("../../../packages/auth-kit/package.json", import.meta.url));

type Pool = { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>; end: () => Promise<void> };
let pool: Pool;

const repo = () =>
  chatDailyRepo({
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = Prisma.sql(strings, ...values);
      return (await pool.query(sql.text, sql.values)).rows;
    },
  } as unknown as DbClient);

const NOW = new Date("2026-12-23T10:00:00.000Z");
const claims = async (count: number, limit: number, now = NOW) =>
  (await Promise.all(Array.from({ length: count }, () => repo().claim(limit, now)))).filter(Boolean).length;
const counts = async () => (await pool.query(`SELECT "day"::text AS day, "replies" FROM chat_daily_counts ORDER BY "day"`)).rows;

before(async () => {
  if (!URL_) return;
  const { Pool: PgPool } = require("pg") as { Pool: new (config: { connectionString: string; max: number; options: string }) => Pool };
  // A session time zone far from UTC: the day must still be the UTC day.
  pool = new PgPool({ connectionString: URL_, max: 20, options: "-c search_path=sahan -c TimeZone=Pacific/Auckland" });
  // The other concurrency test may create the schema at the same moment; a real failure shows at CREATE TABLE.
  await pool.query('CREATE SCHEMA IF NOT EXISTS "sahan"').catch(() => undefined);
  const migration = readFileSync(new URL("../../../prisma/migrations/20261223150000_chatbot_knowledge/migration.sql", import.meta.url), "utf8");
  const create = /CREATE TABLE "chat_daily_counts"[\s\S]*?\n\);/.exec(migration);
  assert.ok(create, "the migration creates chat_daily_counts");
  await pool.query("DROP TABLE IF EXISTS chat_daily_counts");
  await pool.query(create[0]);
});

beforeEach(async () => {
  if (URL_) await pool.query("DELETE FROM chat_daily_counts");
});

after(async () => {
  if (URL_) await pool.end();
});

test("200 simultaneous visitors at a limit of 100: exactly 100 are counted", { skip }, async () => {
  assert.equal(await claims(200, 100), 100);
  assert.deepEqual(await counts(), [{ day: "2026-12-23", replies: 100 }]);
});

test("a limit of 0 refuses the first reply of the day too", { skip }, async () => {
  assert.equal(await claims(5, 0), 0);
  assert.deepEqual(await counts(), []);
});

test("a limit lowered below today's count refuses at once, and a raised one allows again", { skip }, async () => {
  assert.equal(await claims(10, 10), 10);
  assert.equal(await claims(1, 5), 0);
  assert.equal(await claims(5, 12), 2);
});

test("the count starts again at UTC midnight", { skip }, async () => {
  assert.equal(await claims(2, 1, new Date("2026-12-23T23:59:59.999Z")), 1);
  assert.equal(await claims(2, 1, new Date("2026-12-24T00:00:00.000Z")), 1);
  assert.deepEqual((await counts()).map((row) => row.day), ["2026-12-23", "2026-12-24"]);
});
