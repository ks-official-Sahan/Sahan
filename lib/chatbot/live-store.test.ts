import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { ChatSessionInput } from "@sahan-sac/chat-kit/adapter";

import { repos } from "@/lib/data";
import { drainOutbox, type OutboxItem } from "@/lib/neon/outbox";
import { databaseResting } from "@/lib/neon/rest";
import { unseal } from "@/lib/neon/seal";
import { dbDown, plantDatabase, plantStores, setNeonLevel, TEST_SECRET, type CountingKv, type FakeRedis } from "@/lib/neon/test-fakes";

import { liveChatStore } from "./live-store";

let redis: FakeRedis;
let kv: CountingKv;
let database: ReturnType<typeof plantDatabase>;

beforeEach(async () => {
  ({ redis, kv } = plantStores());
  database = plantDatabase();
  await setNeonLevel("normal");
});

const session = (sessionId: string): ChatSessionInput => ({ sessionId, ipHash: "hash", userAgent: "agent", pagePath: "/" });
const turn = (sessionId: string, role: "user" | "assistant", content: string) => ({ sessionId, role, content });
const queued = () => redis.values("outbox").map((value) => unseal<OutboxItem>(value, TEST_SECRET));

test("normally the conversation is read from and written to the database", async () => {
  const store = liveChatStore(session("s1"));
  assert.deepEqual(await store.upsertSession(session("s1")), { sessionId: "s1", ipHash: "hash", userAgent: "agent", pagePath: "/", messagesCount: 0 });
  await store.addMessage(turn("s1", "user", "hello"));
  assert.deepEqual((await store.getRecentMessages("s1", 10)).map(({ content }) => content), ["hello"]);
  assert.equal(redis.values("outbox").length, 0);
});

test("while resting a conversation lives sealed in Redis and its messages wait in the queue", async () => {
  await setNeonLevel("stop");

  // First request: a new conversation.
  let store = liveChatStore(session("s1"));
  assert.equal((await store.upsertSession(session("s1"))).messagesCount, 0);
  assert.deepEqual(await store.getRecentMessages("s1", 10), []);
  await store.addMessage(turn("s1", "user", "my email is ada@example.com"));
  await store.addMessage(turn("s1", "assistant", "Thanks, Ada."));
  // The one database read of the whole rest: which ids are already taken.
  assert.deepEqual(database.statements, ["chatSession.findMany"]);

  // Second request, another instance for all it knows.
  database.statements.length = 0;
  await databaseResting("chat");
  const before = kv.commands + redis.commands;
  store = liveChatStore(session("s1"));
  assert.equal((await store.upsertSession(session("s1"))).messagesCount, 2);
  assert.deepEqual(await store.getRecentMessages("s1", 10), [
    { role: "user", content: "my email is ada@example.com" },
    { role: "assistant", content: "Thanks, Ada." },
  ]);
  await store.addMessage(turn("s1", "user", "What do you charge?"));
  await store.addMessage(turn("s1", "assistant", "It depends."));
  assert.deepEqual(database.statements, [], "the database is not asked at all");
  // 2 reads of the conversation, then a read, a write and a queue push for each message.
  assert.equal(kv.commands + redis.commands - before, 8);

  // Each item brings the session first, so the row is there when the message is saved.
  const items = queued();
  assert.equal(items.length, 4);
  for (const { writes } of items) assert.deepEqual(writes.map(([repo, method]) => `${repo}.${String(method)}`), ["chat.upsertSession", "chat.addMessage"]);

  // The queue is saved: the database now tells the same story.
  const live = await store.getRecentMessages("s1", 10);
  assert.equal((await drainOutbox())?.saved, 4);
  assert.deepEqual((await repos.chat.recentMessages("s1", 10)).map(({ role, content }) => ({ role, content })), live);
  assert.deepEqual(database.sessions.map(({ sessionId, messagesCount }) => [sessionId, messagesCount]), [["s1", 4]]);
});

test("only the last ten turns are kept for the AI", async () => {
  await setNeonLevel("stop");
  const store = liveChatStore(session("s1"));
  await store.upsertSession(session("s1"));
  for (let index = 1; index <= 12; index += 1) await store.addMessage(turn("s1", "user", `message ${index}`));
  const turns = await store.getRecentMessages("s1", 10);
  assert.deepEqual([turns.length, turns[0].content, turns[9].content], [10, "message 3", "message 12"]);
  assert.equal((await store.upsertSession(session("s1"))).messagesCount, 12);
});

test("a conversation that began before the rest is recognised as taken and read from the database once", async () => {
  const early = liveChatStore(session("old"));
  await early.upsertSession(session("old"));
  await early.addMessage(turn("old", "user", "before the rest"));
  await setNeonLevel("stop");
  database.statements.length = 0;

  const store = liveChatStore(session("old"));
  // Not zero: a stranger who knows the id is not treated as its owner.
  assert.equal((await store.upsertSession(session("old"))).messagesCount, 1);
  assert.deepEqual(await store.getRecentMessages("old", 10), [{ role: "user", content: "before the rest" }]);
  await store.addMessage(turn("old", "user", "during the rest"));
  assert.deepEqual((await liveChatStore(session("old")).getRecentMessages("old", 10)).map(({ content }) => content), ["before the rest", "during the rest"]);
  assert.deepEqual(database.statements, ["chatSession.findMany", "chatMessage.findMany"]);
});

test("a database that stops answering mid-conversation switches the request to Redis and the queue", async () => {
  const store = liveChatStore(session("s1"));
  await store.upsertSession(session("s1"));
  database.fail = () => dbDown();
  await store.addMessage(turn("s1", "user", "are you there?"));
  // Redis now holds the turn, so the next read needs no database.
  assert.deepEqual(await store.getRecentMessages("s1", 10), [{ role: "user", content: "are you there?" }]);
  await store.addMessage(turn("s1", "assistant", "Yes."));
  assert.deepEqual(queued().map(({ writes }) => writes.map(([, method]) => method)), [["addMessage"], ["upsertSession", "addMessage"]]);
  assert.equal(redis.values("outbox")[0].includes("there"), false);

  database.fail = null;
  assert.equal((await drainOutbox())?.saved, 2);
  assert.deepEqual(database.messages.map(({ content }) => content), ["are you there?", "Yes."]);

  // Any other failure is not hidden.
  database.fail = () => new Error("column does not exist");
  await assert.rejects(liveChatStore(session("s2")).getRecentMessages("s2", 10), /column does not exist/);
});

// Not so today: with no conversation in Redis the fallback asks the database a second time and its error
// ends the request (getRecentMessages and upsertSession in live-store.ts). Remove `skip` with the fix.
test("a database that does not answer at all still gives an answer, without history", async () => {
  database.fail = () => dbDown();
  const store = liveChatStore(session("s1"));
  assert.deepEqual(await store.getRecentMessages("s1", 10), []);
  assert.equal((await store.upsertSession(session("s1"))).messagesCount, 0);
});
