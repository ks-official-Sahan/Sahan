import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiConfig, ChainEntry } from "@sahan-sac/ai-core/config";
import type { ChainFacts } from "@sahan-sac/ai-core/chain";

import { saveMainChain, type ChainSaveDeps } from "./chains";
import { previewChains } from "./chain-preview";
import type { StoredConfig } from "./providers";

const actor = { id: "u1", email: "dev@example.com", role: "SUPER_ADMIN", sid: "s1" };
const model = (id: string, paid: boolean, efforts: ChainFacts["providers"][number]["models"][number]["efforts"] = []) => ({
  id,
  label: id,
  efforts,
  known: true,
  paid,
  answeringAtRelease: !paid,
});
const facts: ChainFacts = {
  paidAllowed: true,
  providers: [
    { id: "gemini", label: "Gemini", missing: [], training: "may", models: [model("flash", false)] },
    { id: "anthropic", label: "Claude", missing: [], training: "no", models: [model("opus", true, ["low", "medium"])] },
  ],
};
const list = [{ provider: "gemini", model: "flash" }, { provider: "anthropic", model: "opus", effort: "medium" as const }];
const entry = (name: string, group: string, paid: boolean): ChainEntry => ({ name, group, model: name.split("/")[1]!, paid });

function fakeDeps(stored: StoredConfig | null, overrides: Partial<ChainSaveDeps> = {}) {
  const saved: Array<Parameters<ChainSaveDeps["save"]>[0]> = [];
  const deps: ChainSaveDeps = {
    requireStepUp: async () => ({ ok: true }),
    read: async () => stored,
    save: async (row) => {
      saved.push(row);
      return { ok: true };
    },
    facts: async () => facts,
    // A paid model starts running only once a chain lists it; the default is a free gemini only.
    resolve: async (config: AiConfig) => {
      const main = config.chains?.main ?? [];
      return main.map((item) => entry(`${item.provider}/${item.model}`, item.provider, item.provider === "anthropic"));
    },
    ...overrides,
  };
  return { deps, saved };
}

const input = (over: Partial<Parameters<typeof saveMainChain>[0]> = {}) => ({ actor, items: list, expectedVersion: 0, confirmed: ["anthropic/opus"], ...over });

test("refuses without the MFA window before anything is read or written", async () => {
  let read = false;
  const { deps, saved } = fakeDeps(null, {
    requireStepUp: async () => ({ ok: false, error: "step_up_needed" }),
    read: async () => {
      read = true;
      return null;
    },
  });
  assert.deepEqual(await saveMainChain(input(), deps), { ok: false, error: "step_up_needed" });
  assert.equal(read, false);
  assert.equal(saved.length, 0);
});

test("a stale version is refused and writes nothing", async () => {
  const { deps, saved } = fakeDeps({ version: 3, config: {} });
  assert.deepEqual(await saveMainChain(input({ expectedVersion: 2 }), deps), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("an invalid list is refused and writes nothing", async () => {
  const { deps, saved } = fakeDeps(null);
  assert.deepEqual(await saveMainChain(input({ items: [{ provider: "gemini", model: "nope" }] }), deps), { ok: false, error: "unknown_model" });
  assert.deepEqual(await saveMainChain(input({ items: [] }), deps), { ok: false, error: "invalid" });
  assert.equal(saved.length, 0);
});

test("a missing or wrong confirmation is refused with the list it needs, and writes nothing", async () => {
  const { deps, saved } = fakeDeps(null);
  assert.deepEqual(await saveMainChain(input({ confirmed: undefined }), deps), { ok: false, error: "confirmation_required", starting: ["anthropic/opus"] });
  assert.deepEqual(await saveMainChain(input({ confirmed: [] }), deps), { ok: false, error: "confirmation_required", starting: ["anthropic/opus"] });
  assert.deepEqual(await saveMainChain(input({ confirmed: ["anthropic/haiku"] }), deps), { ok: false, error: "confirmation_required", starting: ["anthropic/opus"] });
  assert.equal(saved.length, 0);
});

test("with the confirmed list the chain is saved as the next version, with audit meta of paths and version only", async () => {
  const { deps, saved } = fakeDeps({ version: 4, config: { switches: { blog: true } } });
  const result = await saveMainChain(input({ expectedVersion: 4 }), deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 5 });
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0]!.config.chains?.main, list);
  assert.deepEqual(saved[0]!.config.switches, { blog: true }, "other settings stay");
  assert.deepEqual(saved[0]!.event.meta, { version: 5, paths: ["chains.main"] });
  assert.equal(JSON.stringify(saved[0]!.event).includes("fake"), false);
});

test("an unchanged chain writes nothing", async () => {
  const stored = { version: 2, config: { chains: { main: list } } };
  const { deps, saved } = fakeDeps(stored);
  assert.deepEqual(await saveMainChain(input({ expectedVersion: 2, confirmed: [] }), deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
});

test("an unreadable stored configuration is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 1, config: { providers: "broken" } });
  assert.deepEqual(await saveMainChain(input({ expectedVersion: 1 }), deps), { ok: false, error: "unreadable" });
  assert.equal(saved.length, 0);
});

test("a lost race on the version write is reported as stale", async () => {
  const { deps } = fakeDeps(null, { save: async () => ({ ok: false, error: "taken" }) });
  assert.deepEqual(await saveMainChain(input(), deps), { ok: false, error: "stale" });
});

test("preview: each purpose gets the saved order, through the resolver", () => {
  const preview = previewChains(facts, {}, [{ provider: "anthropic", model: "opus", effort: "low" }, { provider: "gemini", model: "flash" }]);
  assert.deepEqual(preview.blog.entries.map((e) => [e.name, e.effort]), [["anthropic/opus", "low"], ["gemini/flash", undefined]]);
  assert.deepEqual(preview.chat.skipped, [], "paid use allowed by the environment: nothing is skipped");
});

test("preview: paid use missing shows needs_paid_use for a paid entry", () => {
  const preview = previewChains({ ...facts, paidAllowed: false }, {}, [{ provider: "anthropic", model: "opus" }]);
  assert.equal(preview.blog.skipped[0]!.reason, "needs_paid_use");
});
