import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

// The one test of the queue against a real database: the fakes in outbox.test.ts cannot show that a
// sealed item still fits the repository and its transaction. Run it against the local e2e database:
//   set -a; . .tmp-e2e/serve.env; set +a; OUTBOX_DB_TEST=1 node --conditions=react-server --import tsx --test lib/neon/outbox.db.test.ts
test("a held form entry and its chat link reach a real database exactly once", { skip: !process.env.OUTBOX_DB_TEST }, async () => {
  const { applyItem, drain } = await import("./outbox");
  const { seal, unseal } = await import("./seal");
  const { repos } = await import("@/lib/data");
  const { draftInquiry } = await import("@/lib/inquiries/service");
  type Item = Parameters<typeof applyItem>[0];

  const secret = "s".repeat(48);
  const at = new Date("2026-12-01T10:20:30.456Z");
  const sessionId = `outbox-${randomUUID()}`;
  const { data } = draftInquiry({ name: "Queue Test", email: `${sessionId}@example.test`, message: "held while the database rested", source: "chatbot", spamScore: 0 }, at);
  const list = [
    seal({ id: randomUUID(), at, writes: [["chat", "upsertSession", { sessionId, ipHash: null, userAgent: null, pagePath: null }]] } satisfies Item, secret),
    seal({ id: randomUUID(), at, writes: [["inquiries", "create", data], ["chat", "addMessage", { sessionId, role: "user", content: "hello", tokens: null, latencyMs: null, createdAt: at }]] } satisfies Item, secret),
  ];
  const setAside: string[] = [];
  let lose = 1;
  const deps = {
    store: {
      push: async () => list.length,
      read: async (count: number) => list.slice(0, count),
      // The second item's removal is lost once, as when Redis does not answer after the commit.
      remove: async (value: string) => {
        if (value === list.at(-1) && list.length === 1 && lose-- > 0) throw new Error("redis did not answer");
        list.splice(list.indexOf(value), 1);
      },
      setAside: async (value: string) => void setAside.push(value),
    },
    open: (value: string) => unseal<Item>(value, secret),
    apply: applyItem,
    now: Date.now,
  };

  await assert.rejects(drain(deps, 20_000), /redis did not answer/);
  assert.deepEqual(await drain(deps, 20_000), { saved: 0, setAside: [], unavailable: false });
  assert.deepEqual([list, setAside], [[], []]);

  const stored = await repos.inquiries.findDetail(data.id);
  assert.equal(stored?.email, data.email);
  assert.equal(stored?.createdAt.toISOString(), at.toISOString());
  const messages = await repos.chat.recentMessages(sessionId, 10);
  assert.deepEqual(messages.map((m) => [m.content, m.createdAt.toISOString()]), [["hello", at.toISOString()]]);
});
