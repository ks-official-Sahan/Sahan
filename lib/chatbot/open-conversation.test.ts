import assert from "node:assert/strict";
import { test } from "node:test";

import { ownedConversations } from "./conversation-cookie";
import { openConversation } from "./open-conversation";

const SECRET = "test-secret";
const [MINE, OTHER] = ["11111111-2222-4333-8444-555555555555", "99999999-2222-4333-8444-555555555555"];

/** One stored turn per conversation in `counts` that has messages. */
function fake(counts: Record<string, number> = {}) {
  const reads: string[] = [];
  const store = {
    getRecentMessages: async (id: string) => (reads.push(id), [{ role: "user", content: `private words in ${id}` }]),
    upsertSession: async ({ sessionId }: { sessionId: string }) => ({ messagesCount: counts[sessionId] ?? 0 }),
  };
  const open = async (sessionId: string, cookie?: string, secret: string | undefined = SECRET) => {
    const { history, opened } = openConversation({ sessionId }, { cookie, secret }, store);
    return { history: await history, ...(await opened) };
  };
  return { reads, open, counts };
}

test("the first message has no cookie: it is stored, and the conversation is signed for this browser", async () => {
  const { reads, open, counts } = fake();
  const first = await open(MINE);
  assert.deepEqual([first.history, first.mayStore, reads], [[], true, []]);
  counts[MINE] = 2;
  const next = await open(MINE, first.cookie);
  assert.equal(next.history.length, 1);
  assert.deepEqual([next.mayStore, next.cookie], [true, undefined]);
});

test("someone who only knows the id reads nothing, adds nothing and gets no cookie", async () => {
  const { reads, open } = fake({ [MINE]: 4 });
  const other = (await open(OTHER)).cookie;
  for (const cookie of [undefined, other, `${MINE}.${"a".repeat(43)}`]) {
    assert.deepEqual(await open(MINE, cookie), { history: [], mayStore: false });
  }
  assert.deepEqual(reads, []);
});

test("a second tab does not take the first one's conversation away", async () => {
  const { open, counts } = fake();
  const first = (await open(MINE)).cookie;
  const both = (await open(OTHER, first)).cookie;
  Object.assign(counts, { [MINE]: 2, [OTHER]: 2 });
  assert.deepEqual(ownedConversations(both, SECRET), [OTHER, MINE]);
  assert.equal((await open(MINE, both)).history.length, 1);
});

test("without a secret nobody can prove a conversation, so only its first message is stored", async () => {
  const { open } = fake({ [MINE]: 1 });
  const { history, opened } = openConversation({ sessionId: MINE }, { cookie: undefined, secret: undefined }, { getRecentMessages: async () => assert.fail(), upsertSession: async () => ({ messagesCount: 1 }) });
  assert.deepEqual([await history, await opened], [[], { mayStore: false }]);
  assert.equal((await open(MINE)).mayStore, false);
});
