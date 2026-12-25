import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { applyItem, drain, drainOutbox, enqueue, outboxSizes, requeueSetAside, saver, type DrainDeps, type OutboxItem, type OutboxStore, type Write } from "./outbox";
import { seal, unseal } from "./seal";
import { dbDown, plantDatabase, plantStores, setNeonLevel, setRedisDegraded, TEST_SECRET, type CountingKv, type FakeRedis } from "./test-fakes";

let redis: FakeRedis;
let kv: CountingKv;
let database: ReturnType<typeof plantDatabase>;

beforeEach(async () => {
  ({ redis, kv } = plantStores());
  database = plantDatabase();
  database.sessions.push({ sessionId: "s1", messagesCount: 0 });
  await setNeonLevel("normal");
});

const row = (sessionId: string, content: string, createdAt = new Date()) => ({ sessionId, role: "user", content, tokens: null, latencyMs: null, createdAt });
const message = (content: string): Write => ["chat", "addMessage", row("s1", content)];
const visitor = (sessionId: string): Write => ["chat", "upsertSession", { sessionId, ipHash: null, userAgent: null, pagePath: null }];
/** The row of a queued addMessage: the tuple's third place, which the union of every write does not let TypeScript index. */
const rowOf = (write: Write) => (write as unknown as [string, string, ReturnType<typeof row>])[2];
const saved = () => database.messages.map(({ content }) => content);
const open = (value: string) => unseal<OutboxItem>(value, TEST_SECRET);
const item = (id: string, ...writes: Write[]) => seal({ id, at: new Date(), writes } satisfies OutboxItem, TEST_SECRET);

/** The queue on two arrays, with a removal that can fail as a lost Redis answer does. */
function arrayStore(list: string[]) {
  const failed: string[] = [];
  const store: OutboxStore & { removeFails: number } = {
    removeFails: 0,
    push: async (value) => list.push(value),
    read: async (count) => list.slice(0, count),
    remove: async (value) => {
      if (store.removeFails-- > 0) throw new Error("fetch failed");
      list.splice(list.indexOf(value), 1);
    },
    setAside: async (value) => {
      failed.push(value);
      list.splice(list.indexOf(value), 1);
    },
  };
  return { store, failed, deps: { store, open, apply: applyItem, now: Date.now } satisfies DrainDeps };
}

test("without Redis a write goes straight to the database", async () => {
  plantStores({ redis: false });
  await setNeonLevel("stop");
  const results = await saver("chat")(message("direct"));
  assert.equal((results?.[0] as { content: string }).content, "direct");
  assert.deepEqual(saved(), ["direct"]);
  assert.equal(await enqueue([message("x")]), false);
  assert.equal(await drainOutbox(), null);
  assert.equal(await outboxSizes(), null);
});

test("several writes of one save commit together, or not at all", async () => {
  const save = saver("chat");
  await save(visitor("s2"), ["chat", "addMessage", row("s2", "both")]);
  assert.deepEqual(database.statements.filter((name) => name === "begin" || name === "commit"), ["begin", "commit"]);
  assert.deepEqual(saved(), ["both"]);

  database.fail = (statement) => (statement === "chatMessage.create" ? new Error("value too long") : null);
  await assert.rejects(save(visitor("s3"), ["chat", "addMessage", row("s3", "neither")]), /value too long/);
  assert.equal(database.sessions.some(({ sessionId }) => sessionId === "s3"), false, "the session was rolled back with its message");
  assert.equal(redis.values("outbox").length, 0, "a refused write is not queued");
});

test("while its area rests, a save is queued sealed and nothing reaches the database", async () => {
  await setNeonLevel("stop");
  const at = new Date("2026-12-25T08:00:00.000Z");
  const result = await saver("chat")(["chat", "addMessage", row("s1", "my email is ada@example.com", at)]);
  assert.equal(result, null);
  assert.deepEqual(database.statements, []);

  const [queued] = redis.values("outbox");
  assert.equal(redis.values("outbox").length, 1);
  for (const text of [queued, ...queued.split(".").map((part) => Buffer.from(part, "base64url").toString("latin1"))]) {
    assert.equal(/ada@example|addMessage|chat/.test(text), false, "Redis cannot read the item");
  }
  const { id, writes } = open(queued);
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(writes[0][1], "addMessage");
  const { createdAt } = rowOf(writes[0]);
  assert.ok(createdAt instanceof Date, "a date is still a date after the queue");
  assert.equal(createdAt.getTime(), at.getTime());

  // An area that is switched off keeps writing to the database.
  await setNeonLevel("stop", { chat: false });
  assert.ok(await saver("chat")(message("still direct")));
});

test("a database that does not answer queues the write, and the rest of the request after it", async () => {
  const save = saver("chat");
  database.fail = () => dbDown();
  assert.equal(await save(message("first")), null);
  // The database answers again, but this request stays on the queue: its writes must keep their order.
  database.fail = null;
  database.statements.length = 0;
  assert.equal(await save(message("second")), null);
  assert.deepEqual(database.statements, []);
  assert.deepEqual(redis.values("outbox").map((value) => rowOf(open(value).writes[0]).content), ["first", "second"]);
});

test("when the queue cannot take a write either, the database is used after all", async () => {
  await setNeonLevel("stop");
  redis.failure = new Error("fetch failed");
  assert.ok(await saver("chat")(message("fallback of the fallback")));
  assert.deepEqual(saved(), ["fallback of the fallback"]);

  // Neither works: the caller hears the database's error, not a silent loss.
  database.fail = () => dbDown();
  await assert.rejects(saver("chat")(message("lost")), /reach database/);
});

test("a queued item is reported as queued even when no early run can be scheduled", async () => {
  // The 500th item asks for an early run with after(), which throws outside a request.
  redis.lists.set("sahan:neon:outbox", Array.from({ length: 499 }, (_, index) => `filler-${index}`));
  assert.equal(await enqueue([message("the 500th")]), true);
  assert.equal(redis.values("outbox").length, 500);
});

test("drain saves the items in the order they were queued", async () => {
  const { deps, store } = arrayStore([item("a", message("1")), item("b", message("2"), message("3")), item("c", message("4"))]);
  assert.deepEqual(await drain(deps, 10_000), { saved: 3, setAside: [], unavailable: false });
  assert.deepEqual(saved(), ["1", "2", "3", "4"]);
  assert.deepEqual(await store.read(10), []);
  assert.equal(database.sessions[0].messagesCount, 4);
});

test("an item is saved exactly once when the run dies between the commit and the removal", async () => {
  const list = [item("a", message("1")), item("b", message("2"))];
  const { deps, store, failed } = arrayStore(list);
  store.removeFails = 1;
  await assert.rejects(drain(deps, 10_000), /fetch failed/);
  assert.deepEqual(saved(), ["1"]);
  assert.equal(list.length, 2, "the saved item is still first in the list");
  assert.deepEqual(failed, [], "and was not set aside, from where a retry would save it twice");

  assert.deepEqual(await drain(deps, 10_000), { saved: 1, setAside: [], unavailable: false });
  assert.deepEqual(saved(), ["1", "2"]);
  assert.equal(database.sessions[0].messagesCount, 2);
  assert.deepEqual(list, []);
});

test("a database that stops answering mid-run keeps the item and everything after it", async () => {
  const list = [item("a", message("1")), item("b", message("2")), item("c", message("3"))];
  const { deps, failed } = arrayStore(list);
  database.fail = (statement, detail) => (statement === "chatMessage.create" && detail === "2" ? dbDown() : null);
  assert.deepEqual(await drain(deps, 10_000), { saved: 1, setAside: [], unavailable: true });
  assert.equal(list.length, 2);
  assert.deepEqual(failed, []);
  assert.equal(database.sessions[0].messagesCount, 1, "the half-applied item was rolled back");

  database.fail = null;
  assert.deepEqual(await drain(deps, 10_000), { saved: 2, setAside: [], unavailable: false });
  assert.deepEqual(saved(), ["1", "2", "3"]);
});

test("an item the database refuses is set aside and does not hold up the ones behind it", async () => {
  const list = [item("a", message("1")), item("bad", message("poison")), seal({ other: "secret" }, "another-secret".repeat(4)), item("c", message("2"))];
  const { deps, failed } = arrayStore(list);
  database.fail = (statement, detail) => (statement === "chatMessage.create" && detail === "poison" ? new Error("invalid input syntax") : null);
  assert.deepEqual(await drain(deps, 10_000), { saved: 2, setAside: ["chat.addMessage", "unreadable item"], unavailable: false });
  assert.deepEqual(saved(), ["1", "2"]);
  assert.deepEqual(list, []);
  assert.equal(failed.length, 2);
});

test("drain stops when its time is up and leaves the rest queued", async () => {
  const list = [item("a", message("1")), item("b", message("2")), item("c", message("3"))];
  const { deps } = arrayStore(list);
  let clock = 0;
  // Each look at the clock takes 4 ms of a 10 ms budget.
  const result = await drain({ ...deps, now: () => (clock += 4) }, 10);
  assert.equal(result.saved, 1);
  assert.equal(list.length, 2);
});

test("drainOutbox saves what was queued, and items set aside come back with requeueSetAside", async () => {
  await setNeonLevel("stop");
  const save = saver("chat");
  for (const content of ["1", "poison", "2"]) assert.equal(await save(message(content)), null);
  assert.deepEqual(await outboxSizes(), { waiting: 3, setAside: 0 });

  database.fail = (statement, detail) => (statement === "chatMessage.create" && detail === "poison" ? new Error("invalid input syntax") : null);
  const result = await drainOutbox();
  assert.deepEqual(result, { saved: 2, setAside: ["chat.addMessage"], unavailable: false });
  assert.deepEqual(saved(), ["1", "2"]);
  assert.deepEqual(await outboxSizes(), { waiting: 0, setAside: 1 });
  assert.equal(await kv.get("neon:outbox:lock"), null, "the lock is given back");

  // The cause is fixed; the owner tries again.
  database.fail = null;
  await requeueSetAside();
  assert.deepEqual(await outboxSizes(), { waiting: 1, setAside: 0 });
  assert.equal((await drainOutbox())?.saved, 1);
  assert.deepEqual(saved(), ["1", "2", "poison"]);
  // A second run finds nothing and saves nothing twice.
  assert.deepEqual(await drainOutbox(), { saved: 0, setAside: [], unavailable: false });
  assert.equal(database.messages.length, 3);
});

test("drainOutbox does nothing while another run holds the lock, or while the lock is only in memory", async () => {
  await enqueue([message("waiting")]);
  await kv.set("neon:outbox:lock", 1, { ttlSeconds: 120 });
  assert.equal(await drainOutbox(), null);
  assert.deepEqual(saved(), []);
  assert.equal(redis.values("outbox").length, 1);

  await kv.del("neon:outbox:lock");
  setRedisDegraded(true);
  assert.equal(await drainOutbox(), null);
  assert.deepEqual(saved(), []);

  setRedisDegraded(false);
  assert.equal((await drainOutbox())?.saved, 1);
});

test("drainOutbox never throws when Redis fails", async () => {
  await enqueue([message("waiting")]);
  redis.failure = new Error("fetch failed");
  assert.equal(await drainOutbox(), null);
  redis.failure = null;
  assert.equal(redis.values("outbox").length, 1);
});
