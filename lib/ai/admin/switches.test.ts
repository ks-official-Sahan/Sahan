import assert from "node:assert/strict";
import { test } from "node:test";

import { setAiSwitch, type AiSwitchDeps, type AiSwitchInput } from "./switches";
import type { StoredConfig } from "./providers";

const actor = { id: "u1", email: "dev@example.com", role: "DEVELOPER", sid: "s1" };

function fakeDeps(stored: StoredConfig | null, overrides: Partial<AiSwitchDeps> = {}) {
  const saved: Array<Parameters<AiSwitchDeps["save"]>[0]> = [];
  const deps: AiSwitchDeps = {
    read: async () => stored,
    save: async (row) => {
      saved.push(row);
      return { ok: true };
    },
    ...overrides,
  };
  return { deps, saved };
}

const input = (over: Partial<AiSwitchInput> = {}): AiSwitchInput => ({ actor, which: "chatbot", enabled: false, ...over });

test("the first switch saved is version 1 and keeps no other value", async () => {
  const { deps, saved } = fakeDeps(null);
  assert.deepEqual(await setAiSwitch(input(), deps), { ok: true, changed: true, version: 1 });
  assert.deepEqual(saved[0]!.config, { switches: { chatbot: false } });
  assert.equal(saved[0]!.event.action, "ai.switch.changed");
  assert.deepEqual(saved[0]!.event.meta, { version: 1, paths: ["switches.chatbot"] });
});

test("a later save keeps the other switch, the providers and any key it does not know", async () => {
  const stored = { version: 4, config: { providers: { groq: { enabled: false } }, switches: { blog: true }, future: { a: 1 } } };
  const { deps, saved } = fakeDeps(stored);
  assert.deepEqual(await setAiSwitch(input({ which: "chatbot", enabled: true }), deps), { ok: true, changed: true, version: 5 });
  assert.deepEqual(saved[0]!.config, { providers: { groq: { enabled: false } }, switches: { blog: true, chatbot: true }, future: { a: 1 } });
  assert.deepEqual(saved[0]!.event.meta, { version: 5, paths: ["switches.chatbot"] });
});

test("the same value again writes nothing", async () => {
  const { deps, saved } = fakeDeps({ version: 2, config: { switches: { blog: false } } });
  assert.deepEqual(await setAiSwitch(input({ which: "blog", enabled: false }), deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("a saved configuration that does not match the schema is never overwritten", async () => {
  const { deps, saved } = fakeDeps({ version: 3, config: { switches: { chatbot: "yes" } } });
  assert.deepEqual(await setAiSwitch(input({ enabled: true }), deps), { ok: false, error: "unreadable" });
  assert.equal(saved.length, 0);
});

test("a save that loses the race reports taken and changes nothing else", async () => {
  const { deps } = fakeDeps({ version: 3, config: {} }, { save: async () => ({ ok: false, error: "taken" }) });
  assert.deepEqual(await setAiSwitch(input({ enabled: true }), deps), { ok: false, error: "taken" });
});
