import assert from "node:assert/strict";
import { test } from "node:test";

import { PRIVACY_KEY } from "@/lib/chatbot/privacy";
import type { Repos, withTx } from "@/lib/data";

import { AI_USES_KEY, aiUsesNow, setAiUse } from "./switches";

const actor = { id: "u1", email: "dev@example.com", role: "SUPER_ADMIN" };
const OFF = { weeklyDrafts: false, leadDrafts: false };

function world(wordingLiveAt: string | null) {
  const stored = new Map<string, unknown>([[PRIVACY_KEY, { wordingLiveAt, deletionStartedAt: null }]]);
  const audits: string[] = [];
  const client = {
    settings: {
      find: async (key: string) => (stored.has(key) ? { value: stored.get(key) } : null),
      upsert: async (key: string, value: unknown) => void stored.set(key, value),
    },
    audit: { create: async (row: { action: string }) => void audits.push(row.action) },
  } as unknown as Repos;
  const tx = ((fn: (client: Repos) => Promise<unknown>) => fn(client)) as typeof withTx;
  return { stored, audits, client, tx };
}

test("both are off at first, and cannot be switched on without the approval", async () => {
  const w = world(null);
  assert.deepEqual(await aiUsesNow(w.client), { ...OFF, allowed: false });
  assert.deepEqual(await setAiUse(actor, "weeklyDrafts", true, w.tx), { ok: false });
  assert.equal(w.stored.has(AI_USES_KEY), false);
  assert.deepEqual(w.audits, []);
});

test("with the approval one is switched on alone, with its audit row", async () => {
  const w = world("2026-12-01T00:00:00.000Z");
  assert.deepEqual(await setAiUse(actor, "weeklyDrafts", true, w.tx), { ok: true });
  assert.deepEqual(await aiUsesNow(w.client), { weeklyDrafts: true, leadDrafts: false, allowed: true });
  assert.deepEqual(w.audits, ["chatbot.ai_use.changed"]);
});

test("clearing the approval switches both off, and a new approval does not bring them back", async () => {
  const w = world("2026-12-01T00:00:00.000Z");
  await setAiUse(actor, "leadDrafts", true, w.tx);
  w.stored.set(PRIVACY_KEY, { wordingLiveAt: null, deletionStartedAt: null });
  assert.deepEqual(await aiUsesNow(w.client), { ...OFF, allowed: false });
  w.stored.set(PRIVACY_KEY, { wordingLiveAt: "2026-12-20T00:00:00.000Z", deletionStartedAt: null });
  assert.deepEqual(await aiUsesNow(w.client), { ...OFF, allowed: true });
});

test("a failed read means off", async () => {
  const w = world("2026-12-01T00:00:00.000Z");
  const find = w.client.settings.find;
  w.client.settings.find = async (key) => (key === AI_USES_KEY ? Promise.reject(new Error("down")) : find(key));
  assert.deepEqual(await aiUsesNow(w.client), { ...OFF, allowed: false });
});
