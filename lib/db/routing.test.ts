import assert from "node:assert/strict";
import { test } from "node:test";

import { isDbUnavailable } from "@/lib/data/prisma/errors";

import { type DatabaseName, standbyConfigured } from "./active";
import { FENCED, routedAdapter } from "./routing";

type Factories = Parameters<typeof routedAdapter>[0];

/** Two databases of which only `open` accepts writes, behind a server that believes in `believed`. */
async function server(open: DatabaseName | null, believed: DatabaseName) {
  const calls: string[] = [];
  const run = (name: DatabaseName) => async ({ sql }: { sql: string }) => {
    calls.push(`${name}: ${sql}`);
    // The shape Prisma's driver adapters throw.
    if (sql === "write" && name !== open) throw Object.assign(new Error("DriverAdapterError"), { cause: { originalMessage: FENCED } });
    if (sql === "broken") throw new Error("syntax error");
    return name;
  };
  const factory = (name: DatabaseName) => ({
    provider: "postgres",
    adapterName: "fake",
    connect: async () => ({ queryRaw: run(name), executeRaw: run(name), startTransaction: async () => ({ queryRaw: run(name), executeRaw: run(name) }) }),
  });
  let active = believed;
  const adapter = await routedAdapter({ primary: factory("primary"), backup: factory("backup") } as unknown as Factories, { active: async () => active, note: (name) => void (active = name) }).connect();
  const query = (sql: string) => ({ sql, args: [], argTypes: [] });
  return { adapter, calls, query, active: () => active };
}

test("statements go to the active database only", async () => {
  const { adapter, calls, query } = await server("backup", "backup");
  await adapter.queryRaw(query("read"));
  await adapter.executeRaw(query("write"));
  assert.deepEqual(calls, ["backup: read", "backup: write"]);
});

test("a server with an old answer is corrected by the fence, once", async () => {
  const { adapter, calls, query, active } = await server("backup", "primary");
  await adapter.executeRaw(query("write"));
  await adapter.executeRaw(query("write"));
  assert.deepEqual(calls, ["primary: write", "backup: write", "backup: write"]);
  assert.equal(active(), "backup");
});

test("during a switch both refuse, and the write counts as database unavailable, so it is queued", async () => {
  const { adapter, query, active } = await server(null, "primary");
  await assert.rejects(adapter.executeRaw(query("write")), (error) => isDbUnavailable(error));
  assert.equal(active(), "primary");
});

test("a transaction stays on one database; after a refusal the next one goes to the other", async () => {
  const { adapter, query } = await server("backup", "primary");
  const first = await adapter.startTransaction();
  await assert.rejects(first.executeRaw(query("write")), (error) => isDbUnavailable(error));
  const second = await adapter.startTransaction();
  assert.equal(await second.executeRaw(query("write")), "backup");
});

test("another error is never sent to the second database", async () => {
  const { adapter, calls, query } = await server("primary", "primary");
  await assert.rejects(adapter.queryRaw(query("broken")), /syntax error/);
  assert.deepEqual(calls, ["primary: broken"]);
});

test("a local database never pairs with a remote standby, nor one schema with another", () => {
  const remote = "postgresql://u:p@ep-one.neon.tech/db";
  assert.equal(standbyConfigured({ DATABASE_URL: remote, BACKUP_DATABASE_URL: "postgresql://u:p@ep-two.neon.tech/db?schema=sahan" }), true);
  assert.equal(standbyConfigured({ DATABASE_URL: "postgresql://u:p@localhost/db", BACKUP_DATABASE_URL: remote }), false);
  assert.equal(standbyConfigured({ DATABASE_URL: `${remote}?schema=sahan_test`, BACKUP_DATABASE_URL: remote }), false);
  assert.equal(standbyConfigured({ DATABASE_URL: remote }), false);
});
