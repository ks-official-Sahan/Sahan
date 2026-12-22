import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { conversationPruneJob, CONVERSATION_PRUNE_BATCH } from "@/lib/cron/jobs";
import type { Repos, withTx } from "@/lib/data";
import { chatRepo } from "@/lib/data/prisma/chat";
import type { DbClient } from "@/lib/data/prisma/client";

import { chatbotAiUsesAllowed, clearWordingLive, recordWordingLive, startDeletion } from "./privacy";
import { startDeletionText, WORDING_LIVE_TEXT } from "./privacy-text";

const developer = { id: "u1", email: "dev@example.com", role: "DEVELOPER" };
const owner = { ...developer, role: "SUPER_ADMIN" };
const LIVE = "2026-12-01T00:00:00.000Z";

/** One stored setting, `expired` conversations, and what was written. */
function world(value: unknown = null, expired = 0) {
  const state = { value, expired, batches: [] as number[], cutoffs: [] as Date[], audits: [] as string[] };
  const client = {
    settings: {
      find: async () => (state.value === null ? null : { value: state.value }),
      upsert: async (_key: string, next: unknown) => void (state.value = next),
    },
    audit: { create: async (row: { action: string }) => void state.audits.push(row.action) },
    chat: {
      countExpired: async () => state.expired,
      deleteExpired: async (cutoff: Date, limit: number) => {
        const count = Math.min(limit, state.expired);
        state.expired -= count;
        state.batches.push(count);
        state.cutoffs.push(cutoff);
        return count;
      },
    },
  } as unknown as Repos;
  const tx = ((fn: (client: Repos) => Promise<unknown>) => fn(client)) as typeof withTx;
  return { state, client, tx };
}

describe("chatbotAiUsesAllowed", () => {
  test("no without a record, with an invalid one, and when the read fails", async () => {
    assert.equal(await chatbotAiUsesAllowed(world().client), false);
    assert.equal(await chatbotAiUsesAllowed(world({ wordingLiveAt: "yes" }).client), false);
    const broken = { settings: { find: async () => Promise.reject(new Error("down")) } } as unknown as Repos;
    assert.equal(await chatbotAiUsesAllowed(broken), false);
  });

  test("yes once recorded, no again once cleared", async () => {
    const { client, tx } = world();
    assert.deepEqual(await recordWordingLive(developer, WORDING_LIVE_TEXT, tx), { ok: true, changed: true });
    assert.equal(await chatbotAiUsesAllowed(client), true);
    await clearWordingLive(developer, tx);
    assert.equal(await chatbotAiUsesAllowed(client), false);
  });
});

describe("the approval", () => {
  test("only a developer can record, start or clear", async () => {
    const { state, client, tx } = world({ wordingLiveAt: LIVE, deletionStartedAt: null });
    const refused = { ok: false, error: "not_developer" };
    assert.deepEqual(await recordWordingLive(owner, WORDING_LIVE_TEXT, tx), refused);
    assert.deepEqual(await startDeletion(owner, startDeletionText(0), client, tx), refused);
    assert.deepEqual(await clearWordingLive(owner, tx), refused);
    assert.deepEqual(state.audits, []);
  });

  test("recording needs the exact text and does not start deletion", async () => {
    const { state, tx } = world();
    assert.deepEqual(await recordWordingLive(developer, "yes", tx), { ok: false, error: "typed_mismatch" });
    await recordWordingLive(developer, WORDING_LIVE_TEXT, tx, new Date(LIVE));
    assert.deepEqual(state.value, { wordingLiveAt: LIVE, deletionStartedAt: null });
    assert.deepEqual(state.audits, ["chatbot.privacy.recorded"]);
  });

  test("starting needs the record first, and the number as it is now", async () => {
    const none = world(null, 3);
    assert.deepEqual(await startDeletion(developer, startDeletionText(3), none.client, none.tx), { ok: false, error: "not_live" });

    const { state, client, tx } = world({ wordingLiveAt: LIVE, deletionStartedAt: null }, 4);
    assert.deepEqual(await startDeletion(developer, startDeletionText(3), client, tx), { ok: false, error: "count_changed", count: 4 });
    assert.deepEqual(state.value, { wordingLiveAt: LIVE, deletionStartedAt: null });
    assert.deepEqual(await startDeletion(developer, startDeletionText(4), client, tx, new Date(LIVE)), { ok: true, changed: true });
    assert.deepEqual(state.value, { wordingLiveAt: LIVE, deletionStartedAt: LIVE });
  });
});

describe("conversationPruneJob", () => {
  test("deletes nothing until deletion has been started", async () => {
    for (const value of [null, { wordingLiveAt: LIVE, deletionStartedAt: null }, { wordingLiveAt: null, deletionStartedAt: LIVE }]) {
      const { state, tx } = world(value, 5);
      assert.deepEqual(await conversationPruneJob(tx), { deleted: 0 });
      assert.deepEqual(state.batches, []);
    }
  });

  test("deletes in batches, 180 days after the last message, and audits each", async () => {
    const { state, tx } = world({ wordingLiveAt: LIVE, deletionStartedAt: LIVE }, CONVERSATION_PRUNE_BATCH + 1);
    const now = Date.parse("2027-01-01T00:00:00Z");
    assert.deepEqual(await conversationPruneJob(tx, now), { deleted: CONVERSATION_PRUNE_BATCH + 1 });
    assert.deepEqual(state.batches, [CONVERSATION_PRUNE_BATCH, 1]);
    assert.equal(now - state.cutoffs[0].getTime(), 180 * 24 * 60 * 60 * 1000);
    assert.equal(state.audits.length, 2);
  });

  test("clearing the record stops a run under way", async () => {
    const { state, client } = world({ wordingLiveAt: LIVE, deletionStartedAt: LIVE }, CONVERSATION_PRUNE_BATCH * 3);
    const tx = (async (fn: (client: Repos) => Promise<unknown>) => {
      const result = await fn(client);
      state.value = { wordingLiveAt: null, deletionStartedAt: null };
      return result;
    }) as typeof withTx;
    assert.deepEqual(await conversationPruneJob(tx), { deleted: CONVERSATION_PRUNE_BATCH });
  });

  test("a failed read of the record deletes nothing", async () => {
    const tx = (async () => Promise.reject(new Error("down"))) as unknown as typeof withTx;
    assert.deepEqual(await conversationPruneJob(tx), { deleted: 0, error: "conversation prune failed" });
  });
});

test("the DELETE itself keeps conversations linked to a lead", async () => {
  let sql = "";
  const client = {
    $executeRaw: async (strings: TemplateStringsArray) => {
      sql = strings.join("?");
      return 0;
    },
  } as unknown as DbClient;
  await chatRepo(client).deleteExpired(new Date(), 10);
  const outer = sql.slice(sql.lastIndexOf(")\n"));
  assert.match(outer, /AND "inquiryId" IS NULL AND "updatedAt" </);
  assert.match(sql, /LIMIT \?/);
});
