import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

import { recordOutcomes, type HealthTx, type Transact } from "@/lib/health/record";
import { aiIncidentRepo } from "./ai-incidents";
import type { DbClient } from "./client";
import { healthStateRepo } from "./health-state";

// Two real connections against Postgres for the row locks behind provider incidents and health claims (#144).
// Runs only when HEALTH_PG_URL names a throwaway local database (for example postgres://user@localhost:5652/health_t);
// otherwise it is skipped. Its own variable, not STRICT_PG_URL: test files run in parallel and each one rebuilds its
// tables in its own schema. The repositories' SQL runs through the same small `pg` shim as ai-strict.concurrency.test.ts.
// Nothing reads DATABASE_URL.

const URL_ = process.env.HEALTH_PG_URL;
const require = createRequire(new URL("../../../packages/auth-kit/package.json", import.meta.url));
const skip = URL_ ? false : "HEALTH_PG_URL not set";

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

const AT = new Date("2026-12-22T10:00:00.000Z");
const failure = { ok: false as const, errorClass: "timeout" };
const success = { ok: true as const };

// Every transaction on its own pooled connection, as production does.
const transact: Transact = <T,>(fn: (tx: HealthTx) => Promise<T>) =>
  (shim(pool) as unknown as { $transaction: (f: (tx: DbClient) => Promise<T>) => Promise<T> }).$transaction((tx) => fn({ aiIncidents: aiIncidentRepo(tx), healthState: healthStateRepo(tx) } as unknown as HealthTx));

before(async () => {
  if (!URL_) return;
  const { Pool } = require("pg") as { Pool: new (config: { connectionString: string; max: number; options?: string }) => typeof pool };
  const admin = new Pool({ connectionString: URL_, max: 1 });
  await admin.query('CREATE SCHEMA IF NOT EXISTS "sahan"');
  await admin.end();
  pool = new Pool({ connectionString: URL_, max: 20, options: "-c search_path=sahan" });
  // Only this ticket's tables, on an empty throwaway schema: the two provider tables as #132 created them, and health_state.
  await pool.query("DROP TABLE IF EXISTS ai_provider_incidents, ai_provider_state, health_state");
  await pool.query(`CREATE TABLE ai_provider_state ("providerId" TEXT NOT NULL PRIMARY KEY, "consecutiveFailures" INTEGER NOT NULL DEFAULT 0, "lastOkAt" TIMESTAMP(3), "lastFailureAt" TIMESTAMP(3), "lastError" TEXT, "checkedAt" TIMESTAMP(3), "models" JSONB, "modelsAt" TIMESTAMP(3))`);
  await pool.query(`CREATE TABLE ai_provider_incidents ("id" TEXT NOT NULL PRIMARY KEY, "providerId" TEXT NOT NULL, "startedAt" TIMESTAMP(3) NOT NULL, "endedAt" TIMESTAMP(3), "lastError" TEXT)`);
  await pool.query(readFileSync(new URL("../../../prisma/migrations/20261222140000_health_state/migration.sql", import.meta.url), "utf8"));
});

after(async () => {
  if (URL_) await pool.end();
});

async function reset(provider: string) {
  await pool.query(`DELETE FROM ai_provider_incidents WHERE "providerId" = $1`, [provider]);
  await pool.query(`DELETE FROM ai_provider_state WHERE "providerId" = $1`, [provider]);
}

async function openCount(provider: string): Promise<number> {
  const rows = await pool.query(`SELECT count(*)::int AS n FROM ai_provider_incidents WHERE "providerId" = $1 AND "endedAt" IS NULL`, [provider]);
  return Number(rows.rows[0].n);
}

test("three failures arrive at once: exactly one incident opens", { skip }, async () => {
  await reset("c-open");
  const results = await Promise.all([1, 2, 3].map(() => recordOutcomes([{ providerId: "c-open", outcome: failure }], AT, "request", transact)));
  const transitions = results.flat();
  assert.deepEqual(transitions, [{ providerId: "c-open", transition: "opened" }]);
  assert.equal(await openCount("c-open"), 1);
  const state = await pool.query(`SELECT "consecutiveFailures" FROM ai_provider_state WHERE "providerId" = 'c-open'`);
  assert.equal(Number(state.rows[0].consecutiveFailures), 3);
});

test("successes arrive at once while an incident is open: it closes once, with one transition", { skip }, async () => {
  await reset("c-close");
  await pool.query(`INSERT INTO ai_provider_state ("providerId", "consecutiveFailures") VALUES ('c-close', 3)`);
  await pool.query(`INSERT INTO ai_provider_incidents ("id", "providerId", "startedAt") VALUES ('c-close-1', 'c-close', $1)`, [AT]);
  const results = await Promise.all([1, 2, 3].map(() => recordOutcomes([{ providerId: "c-close", outcome: success }], AT, "request", transact)));
  assert.deepEqual(results.flat(), [{ providerId: "c-close", transition: "closed" }]);
  assert.equal(await openCount("c-close"), 0);
  const all = await pool.query(`SELECT count(*)::int AS n FROM ai_provider_incidents WHERE "providerId" = 'c-close'`);
  assert.equal(Number(all.rows[0].n), 1, "still one incident row");
});

test("two claims of one limit key: one winner", { skip }, async () => {
  await pool.query(`DELETE FROM health_state WHERE key = 'limit:c-claim'`);
  const wins = await Promise.all([1, 2].map(() => healthStateRepo(shim(pool)).claim("limit:c-claim", AT)));
  assert.equal(wins.filter(Boolean).length, 1);
});

test("two clock claims at once: one winner", { skip }, async () => {
  await pool.query(`DELETE FROM health_state WHERE key = 'clock:c'`);
  const wins = await Promise.all([1, 2].map(() => healthStateRepo(shim(pool)).claimClock("clock:c", AT, 30 * 60_000)));
  assert.equal(wins.filter(Boolean).length, 1);
});

test("opposite-order batches over the same providers do not deadlock", { skip }, async () => {
  await reset("c-x");
  await reset("c-y");
  const rounds = Array.from({ length: 10 }, () => [
    recordOutcomes([{ providerId: "c-x", outcome: failure }, { providerId: "c-y", outcome: failure }], AT, "request", transact),
    recordOutcomes([{ providerId: "c-y", outcome: failure }, { providerId: "c-x", outcome: failure }], AT, "request", transact),
  ]).flat();
  await Promise.all(rounds);
  for (const id of ["c-x", "c-y"]) {
    const state = await pool.query(`SELECT "consecutiveFailures" FROM ai_provider_state WHERE "providerId" = $1`, [id]);
    assert.equal(Number(state.rows[0].consecutiveFailures), 20);
  }
});
