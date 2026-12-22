import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PGlite } from "@electric-sql/pglite";

import { aiActivityRepo } from "./ai-activity";
import type { DbClient } from "./client";
import { table } from "./raw";

// The repository must run every statement on the client it is given: the
// recorder hands it a transaction client, so rows and totals commit together.
test("record runs the row insert and the daily upserts on the one client it was given", async () => {
  const calls: string[] = [];
  const client = {
    aiRequest: { createMany: async () => (calls.push("createMany"), { count: 1 }) },
    $executeRaw: async () => (calls.push("executeRaw"), 1),
  } as unknown as DbClient;
  const row = {
    requestId: "r", purpose: "chat", providerId: "anthropic", model: null, effort: null, result: "ok" as const,
    errorClass: null, ms: 1, inputTokens: 1, outputTokens: 1, estimated: false, costMicros: null,
  };
  const total = { day: "2026-12-22", providerId: "anthropic", model: "", purpose: "chat", requests: 1, failures: 0, inputTokens: 1, outputTokens: 1, costMicros: 0, ms: 1, unpriced: 1 };
  await aiActivityRepo(client).record([row], [total]);
  assert.deepEqual(calls, ["createMany", "executeRaw"]);
});

// Runs the daily upsert on PGlite (real Postgres) with the migration's table, so the SQL is executed, not only built.
test("record adds overlapping daily totals into one row each, in one statement", async () => {
  const target = table("ai_usage_daily").strings[0]!;
  const pg = new PGlite();
  const migration = readFileSync(new URL("../../../prisma/migrations/20261222120000_ai_setup/migration.sql", import.meta.url), "utf8");
  const start = migration.indexOf('CREATE TABLE "ai_usage_daily"');
  const ddl = migration.slice(start, migration.indexOf(");", start) + 2).replace('"ai_usage_daily"', target);
  await pg.exec(`CREATE SCHEMA ${target.split(".")[0]}; ${ddl}`);
  // Prisma flattens nested fragments into one statement with $n placeholders; this does the same for PGlite.
  const flatten = (strings: readonly string[], values: unknown[]): { text: string; params: unknown[] } => {
    let text = "";
    const params: unknown[] = [];
    strings.forEach((s, i) => {
      text += s;
      if (i >= values.length) return;
      const v = values[i] as { strings: string[]; values: unknown[] };
      if (v && typeof v === "object" && "strings" in v) {
        const inner = flatten(v.strings, v.values);
        text += inner.text;
        params.push(...inner.params);
      } else {
        params.push(v);
        text += `$${params.length}`;
      }
    });
    return { text, params };
  };
  let statements = 0;
  const client = {
    $executeRaw: async (strings: readonly string[], ...values: unknown[]) => {
      statements++;
      const { text, params } = flatten(strings, values);
      return (await pg.query(text, params)).affectedRows ?? 0;
    },
  } as unknown as DbClient;
  const total = (providerId: string, model: string, over: object = {}) => ({
    day: "2026-12-22", providerId, model, purpose: "chat", requests: 1, failures: 0, inputTokens: 1, outputTokens: 1, costMicros: 10, ms: 1, unpriced: 0, ...over,
  });
  const repo = aiActivityRepo(client);
  await repo.record([], []);
  assert.equal(statements, 0);
  await repo.record([], [total("z", "m"), total("a", "x", { requests: 2, unpriced: 1 })]);
  await repo.record([], [total("a", "x", { requests: 3, failures: 1, costMicros: 50 })]);
  assert.equal(statements, 2);
  const rows = (await pg.query<{ providerId: string; requests: number; failures: number; costMicros: number; unpriced: number }>(
    `SELECT "providerId", "requests", "failures", "costMicros", "unpriced" FROM ${target} ORDER BY "providerId"`,
  )).rows;
  assert.deepEqual(rows, [
    { providerId: "a", requests: 5, failures: 1, costMicros: 60, unpriced: 1 },
    { providerId: "z", requests: 1, failures: 0, costMicros: 10, unpriced: 0 },
  ]);
  await pg.close();
});
