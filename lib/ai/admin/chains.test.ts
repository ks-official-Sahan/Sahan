import assert from "node:assert/strict";
import { test } from "node:test";

import { chainFor } from "@sahan-sac/ai-core/chain";
import type { AiConfig, ChainEntry } from "@sahan-sac/ai-core/config";
import type { ChainFacts } from "@sahan-sac/ai-core/chain";

import { saveChains, type ChainSaveDeps, type ChainSaveInput } from "./chains";
import { changedScopes, purposeOrder, withChains } from "./chain-preview";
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

// Fake resolver: a purpose's chain is its chosen list, else one free Default model.
const resolve = async (config: AiConfig, purpose: "blog" | "chat"): Promise<ChainEntry[]> => {
  const items = chainFor(config.chains, purpose).items ?? [{ provider: "gemini", model: "flash" }];
  return items.map((item) => entry(`${item.provider}/${item.model}`, item.provider, item.provider === "anthropic"));
};

function fakeDeps(stored: StoredConfig | null, overrides: Partial<ChainSaveDeps> = {}) {
  const saved: Array<Parameters<ChainSaveDeps["save"]>[0]> = [];
  const stepUps: string[] = [];
  const deps: ChainSaveDeps = {
    requireStepUp: async () => {
      stepUps.push("checked");
      return { ok: true };
    },
    read: async () => stored,
    save: async (row) => {
      saved.push(row);
      return { ok: true };
    },
    facts: async () => facts,
    resolve,
    ...overrides,
  };
  return { deps, saved, stepUps };
}

const chainsOf = (over: Partial<ChainSaveInput> = {}) => ({ scopes: ["main"] as const, chains: { main: list }, expectedVersion: 0, confirmed: ["anthropic/opus"], actor, ...over }) as ChainSaveInput;

test("a Main save refuses without the MFA window before anything is read or written", async () => {
  let read = false;
  const { deps, saved } = fakeDeps(null, {
    requireStepUp: async () => ({ ok: false, error: "step_up_needed" }),
    read: async () => {
      read = true;
      return null;
    },
  });
  assert.deepEqual(await saveChains(chainsOf(), deps), { ok: false, error: "step_up_needed" });
  assert.equal(read, false);
  assert.equal(saved.length, 0);
});

test("a chat save needs the MFA window too", async () => {
  const { deps, saved, stepUps } = fakeDeps(null);
  const input = chainsOf({ scopes: ["chat"], chains: { purposes: { chat: { follow: "custom", custom: list } } } });
  await saveChains(input, deps);
  assert.deepEqual(stepUps, ["checked"]);
  assert.equal(saved.length, 1, "written once the paid model is confirmed");
  assert.deepEqual(saved[0]!.event.meta, { version: 1, paths: ["chains.purposes.chat"] });
});

test("a blog save needs no MFA window, only the confirmation", async () => {
  const { deps, saved, stepUps } = fakeDeps(null);
  const input = chainsOf({ scopes: ["blog"], chains: { purposes: { blog: { follow: "custom", custom: list } } }, confirmed: ["anthropic/opus"] });
  assert.deepEqual(await saveChains(input, deps), { ok: true, changed: true, version: 1 });
  assert.deepEqual(stepUps, [], "no MFA check for a blog-only save");
  assert.deepEqual(saved[0]!.event.meta, { version: 1, paths: ["chains.purposes.blog"] });
});

test("a save that changes a scope it did not ask for is refused and writes nothing", async () => {
  const { deps, saved } = fakeDeps(null);
  const input = chainsOf({ scopes: ["blog"], chains: { main: list, purposes: { blog: { follow: "default" } } }, confirmed: ["anthropic/opus"] });
  assert.deepEqual(await saveChains(input, deps), { ok: false, error: "invalid" });
  assert.equal(saved.length, 0);
});

test("a stale version is refused and writes nothing", async () => {
  const { deps, saved } = fakeDeps({ version: 3, config: {} });
  assert.deepEqual(await saveChains(chainsOf({ expectedVersion: 2 }), deps), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("an invalid list is refused and writes nothing", async () => {
  const { deps, saved } = fakeDeps(null);
  assert.deepEqual(await saveChains(chainsOf({ chains: { main: [{ provider: "gemini", model: "nope" }] } }), deps), { ok: false, error: "unknown_model" });
  assert.deepEqual(await saveChains(chainsOf({ chains: { main: [] } }), deps), { ok: false, error: "invalid" });
  assert.deepEqual(await saveChains(chainsOf({ scopes: ["blog"], chains: { purposes: { blog: { follow: "custom" } } } }), deps), { ok: false, error: "invalid" }, "custom needs a list");
  assert.equal(saved.length, 0);
});

test("a missing or wrong confirmation is refused with the list it needs, and writes nothing", async () => {
  const { deps, saved } = fakeDeps(null);
  assert.deepEqual(await saveChains(chainsOf({ confirmed: undefined }), deps), { ok: false, error: "confirmation_required", starting: ["anthropic/opus"] });
  assert.deepEqual(await saveChains(chainsOf({ confirmed: [] }), deps), { ok: false, error: "confirmation_required", starting: ["anthropic/opus"] });
  assert.deepEqual(await saveChains(chainsOf({ confirmed: ["anthropic/haiku"] }), deps), { ok: false, error: "confirmation_required", starting: ["anthropic/opus"] });
  assert.equal(saved.length, 0);
});

test("with the confirmed list the chain is saved as the next version, with audit meta of paths and version only", async () => {
  const { deps, saved } = fakeDeps({ version: 4, config: { switches: { blog: true } } });
  const result = await saveChains(chainsOf({ expectedVersion: 4 }), deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 5 });
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0]!.config.chains?.main, list);
  assert.deepEqual(saved[0]!.config.switches, { blog: true }, "other settings stay");
  assert.deepEqual(saved[0]!.event.meta, { version: 5, paths: ["chains.main"] });
  assert.equal(JSON.stringify(saved[0]!.event).includes("fake"), false);
});

test("switching back to Main keeps the custom list in the saved configuration", async () => {
  const custom = [{ provider: "gemini", model: "flash" }];
  const stored = { version: 2, config: { chains: { main: list, purposes: { blog: { follow: "custom" as const, custom } } } } };
  const { deps, saved } = fakeDeps(stored);
  const result = await saveChains(chainsOf({ scopes: ["blog"], expectedVersion: 2, chains: { purposes: { blog: { follow: "main", custom } } } }), deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 3 });
  assert.deepEqual(saved[0]!.config.chains?.purposes?.blog, { follow: "main", custom });
});

test("an unchanged chain writes nothing and needs no confirmation", async () => {
  const stored = { version: 2, config: { chains: { main: list } } };
  const { deps, saved, stepUps } = fakeDeps(stored);
  assert.deepEqual(await saveChains(chainsOf({ expectedVersion: 2, confirmed: [] }), deps), { ok: true, changed: false, version: 2 });
  assert.equal(saved.length, 0);
  assert.deepEqual(stepUps, ["checked"], "the MFA window is still checked first, as before");
});

test("an unreadable stored configuration is refused", async () => {
  const { deps, saved } = fakeDeps({ version: 1, config: { providers: "broken" } });
  assert.deepEqual(await saveChains(chainsOf({ expectedVersion: 1 }), deps), { ok: false, error: "unreadable" });
  assert.equal(saved.length, 0);
});

test("a lost race on the version write is reported as stale", async () => {
  const { deps } = fakeDeps(null, { save: async () => ({ ok: false, error: "taken" }) });
  assert.deepEqual(await saveChains(chainsOf(), deps), { ok: false, error: "stale" });
});

test("changedScopes names only the parts that differ", () => {
  const custom = [{ provider: "gemini", model: "flash" }];
  assert.deepEqual(changedScopes(undefined, { main: list }), ["main"]);
  assert.deepEqual(changedScopes({ main: list }, { main: list, purposes: { chat: { follow: "main" } } }), ["chat"]);
  assert.deepEqual(changedScopes({ purposes: { blog: { follow: "custom", custom } } }, { purposes: { blog: { follow: "custom", custom: list } } }), ["blog"]);
  assert.deepEqual(changedScopes({ main: list }, { main: list }), []);
});

test("withChains keeps every other setting and the other chain parts", () => {
  const config: AiConfig = { switches: { chatbot: false }, chains: { main: list, purposes: { chat: { follow: "default" } } } };
  assert.deepEqual(withChains(config, { purposes: { blog: { follow: "custom", custom: list } } }), {
    switches: { chatbot: false },
    chains: { main: list, purposes: { chat: { follow: "default" }, blog: { follow: "custom", custom: list } } },
  });
});

test("preview: each purpose shows its own chain, or the Default list when it follows Default", async () => {
  const defaults = { blog: [entry("gemini/flash", "gemini", false)], chat: [entry("gemini/flash", "gemini", false)] };
  const config: AiConfig = { chains: { main: list, purposes: { chat: { follow: "default" } } } };
  const order = await purposeOrder(facts, config, defaults);
  assert.deepEqual(order.blog.map((e) => e.name), ["gemini/flash", "anthropic/opus"]);
  assert.deepEqual(order.chat.map((e) => e.name), ["gemini/flash"]);
});

test("preview: paid use missing shows needs_paid_use through the same resolver", async () => {
  const order = await purposeOrder({ ...facts, paidAllowed: false }, { chains: { main: list } }, { blog: [], chat: [] });
  assert.deepEqual(order.blog.map((e) => e.name), ["gemini/flash"], "the paid model is not in the order");
});

test("a saved list whose model is no longer offered does not block saving another part", async () => {
  const retired = [{ provider: "gemini", model: "retired" }];
  const { deps, saved } = fakeDeps({ version: 3, config: { chains: { purposes: { chat: { follow: "main", custom: retired } } } } } as StoredConfig);
  const chains = { purposes: { chat: { follow: "main", custom: retired }, blog: { follow: "default" } } };
  assert.deepEqual(await saveChains(chainsOf({ scopes: ["blog"], chains, expectedVersion: 3, confirmed: [] }), deps), { ok: true, changed: true, version: 4 });
  assert.deepEqual(saved[0]!.config.chains?.purposes?.chat, { follow: "main", custom: retired });
  // A changed list still has to name offered models.
  const edited = { purposes: { chat: { follow: "custom", custom: [...retired, { provider: "gemini", model: "flash" }] } } };
  assert.deepEqual(await saveChains(chainsOf({ scopes: ["chat"], chains: edited, expectedVersion: 3, confirmed: [] }), deps), { ok: false, error: "unknown_model" });
});
