import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

import { aiStrictRepo } from "./ai-strict";
import type { DbClient } from "./client";
import type { StrictReserveWindow } from "../ai-strict";

// Simultaneous reservations at a strict limit (ticket #152). Runs only when STRICT_PG_URL names a
// throwaway local database (for example postgres://user@localhost:5652/strict_t); otherwise it is skipped.
// The repository's SQL runs here through a small `pg` shim with the same tagged-template shape as Prisma's
// raw queries, so the concurrency is real Postgres row locking. Nothing reads DATABASE_URL.

const URL_ = process.env.STRICT_PG_URL;
const require = createRequire(new URL("../../../packages/auth-kit/package.json", import.meta.url));
const skip = URL_ ? false : "STRICT_PG_URL not set";

type Pg = { query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }> };
let pool: { connect: () => Promise<Pg & { release: () => void }>; end: () => Promise<void>; query: Pg["query"] };

function shim(run: Pg): DbClient {
  // table() returns a raw fragment (no parameter): inline it; every other value is a bound parameter.
  const isRaw = (value: unknown): value is { strings: string[]; values: unknown[] } => typeof value === "object" && value !== null && "strings" in value && "values" in value;
  const build = (strings: readonly string[], values: unknown[]) => {
    let text = "";
    const bound: unknown[] = [];
    strings.forEach((part, i) => {
      text += part;
      if (i >= values.length) return;
      const value = values[i];
      if (isRaw(value)) text += build(value.strings, value.values).text;
      else {
        bound.push(value);
        text += `$${bound.length}`;
      }
    });
    return { text, bound };
  };
  const sqlOf = (strings: TemplateStringsArray, values: unknown[]) => build(strings, values);
  const api = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = sqlOf(strings, values);
      return (await run.query(sql.text, sql.bound)).rows;
    },
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = sqlOf(strings, values);
      return (await run.query(sql.text, sql.bound)).rowCount ?? 0;
    },
    $transaction: async (fn: (tx: DbClient) => Promise<unknown>) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(shim(client));
        await client.query("COMMIT");
        return out;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
  return api as unknown as DbClient;
}

const NOW = new Date("2026-12-22T10:30:15.000Z");
const DAY = new Date("2026-12-22T00:00:00.000Z");
const MINUTE = new Date("2026-12-22T10:30:00.000Z");
const repo = () => aiStrictRepo(shim(pool));

before(async () => {
  if (!URL_) return;
  const { Pool } = require("pg") as { Pool: new (config: { connectionString: string; max: number; options?: string }) => typeof pool };
  // The app's schema ("sahan", see lib/db/url.ts) on the throwaway database; the pool searches it first.
  const admin = new Pool({ connectionString: URL_, max: 1 });
  await admin.query('CREATE SCHEMA IF NOT EXISTS "sahan"');
  await admin.end();
  pool = new Pool({ connectionString: URL_, max: 20, options: "-c search_path=sahan" });
  // Only the migration this ticket adds: the table and its index, on an empty throwaway schema.
  const sql = readFileSync(new URL("../../../prisma/migrations/20261222130000_ai_strict_limits/migration.sql", import.meta.url), "utf8");
  await pool.query("DROP TABLE IF EXISTS ai_strict_counters");
  await pool.query(sql);
});

after(async () => {
  if (URL_) await pool.end();
});

const window = (kind: StrictReserveWindow["kind"], start: Date, requestLimit: number | null, tokenLimit: number | null, offset = 0): StrictReserveWindow => ({ kind, start, requestLimit, tokenLimit, offset });

async function clear(provider: string) {
  await pool.query(`DELETE FROM ai_strict_counters WHERE "providerId" = $1`, [provider]);
}

test("200 simultaneous requests at a 100-request limit: exactly 100 granted", { skip }, async () => {
  await clear("p-count");
  const results = await Promise.all(Array.from({ length: 200 }, () => repo().reserve("p-count", [window("day", DAY, 100, null)], { requests: 1, tokens: 0 }, NOW)));
  assert.equal(results.filter(Boolean).length, 100);
});

test("simultaneous token reservations never pass the limit; with even amounts the sum equals it", { skip }, async () => {
  await clear("p-tokens");
  const amount = 10;
  const results = await Promise.all(Array.from({ length: 250 }, () => repo().reserve("p-tokens", [window("day", DAY, null, 1000)], { requests: 1, tokens: amount }, NOW)));
  const granted = results.filter(Boolean).length;
  assert.equal(granted, 100);
  const rows = await pool.query(`SELECT tokens FROM ai_strict_counters WHERE "providerId" = 'p-tokens' AND kind = 'day'`);
  assert.equal(Number(rows.rows[0].tokens), 1000);
});

test("uneven amounts never pass the limit", { skip }, async () => {
  await clear("p-uneven");
  const sizes = [7, 13, 29, 5, 41];
  const results = await Promise.all(Array.from({ length: 300 }, (_, i) => repo().reserve("p-uneven", [window("day", DAY, null, 500)], { requests: 1, tokens: sizes[i % sizes.length] }, NOW)));
  const rows = await pool.query(`SELECT tokens FROM ai_strict_counters WHERE "providerId" = 'p-uneven' AND kind = 'day'`);
  const used = Number(rows.rows[0].tokens);
  assert.ok(used <= 500, `used ${used}`);
  assert.ok(results.some(Boolean));
});

test("a refused window rolls back the windows already taken: minute 5 requests, total not charged", { skip }, async () => {
  await clear("p-multi");
  const windows = [window("minute", MINUTE, 5, null), window("total", new Date(0), null, 1_000_000)];
  const results = await Promise.all(Array.from({ length: 50 }, () => repo().reserve("p-multi", windows, { requests: 1, tokens: 100 }, NOW)));
  assert.equal(results.filter(Boolean).length, 5);
  const total = await pool.query(`SELECT tokens FROM ai_strict_counters WHERE "providerId" = 'p-multi' AND kind = 'total'`);
  assert.equal(Number(total.rows[0].tokens), 500);
});

test("used elsewhere counts before the total's token limit", { skip }, async () => {
  await clear("p-offset");
  const results = await Promise.all(Array.from({ length: 30 }, () => repo().reserve("p-offset", [window("total", new Date(0), null, 1000, 400)], { requests: 1, tokens: 60 }, NOW)));
  assert.equal(results.filter(Boolean).length, 10);
});

test("settle corrects the same rows to the reported use, up or down, and never below zero", { skip }, async () => {
  await clear("p-settle");
  const windows = [window("day", DAY, null, 1000)];
  assert.equal(await repo().reserve("p-settle", windows, { requests: 1, tokens: 100 }, NOW), true);
  await repo().settle("p-settle", windows, 40 - 100, NOW);
  let rows = await pool.query(`SELECT tokens FROM ai_strict_counters WHERE "providerId" = 'p-settle'`);
  assert.equal(Number(rows.rows[0].tokens), 40);
  await repo().settle("p-settle", windows, 500, NOW);
  rows = await pool.query(`SELECT tokens FROM ai_strict_counters WHERE "providerId" = 'p-settle'`);
  assert.equal(Number(rows.rows[0].tokens), 540);
  await repo().settle("p-settle", windows, -10_000, NOW);
  rows = await pool.query(`SELECT tokens FROM ai_strict_counters WHERE "providerId" = 'p-settle'`);
  assert.equal(Number(rows.rows[0].tokens), 0);
});

test("pruning removes finished minute, day and month rows and never a total", { skip }, async () => {
  await clear("p-prune");
  await repo().reserve("p-prune", [window("minute", new Date("2026-01-01T00:00:00.000Z"), 5, null), window("total", new Date(0), null, 10)], { requests: 1, tokens: 1 }, NOW);
  await repo().pruneFinished(NOW);
  const rows = await pool.query(`SELECT kind FROM ai_strict_counters WHERE "providerId" = 'p-prune' ORDER BY kind`);
  assert.deepEqual(rows.rows.map((r) => r.kind), ["total"]);
});
