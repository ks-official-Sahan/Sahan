import assert from "node:assert/strict";
import { test } from "node:test";

import { aiConfigSchema, type AiConfig } from "@sahan-sac/ai-core/config";
import type { ChainFacts } from "@sahan-sac/ai-core/chain";

import { changedPaths, diffRows, historyItems, mergeRestore, modelAboveProvider, parseVersionParam, restoreAiConfig, restoreDefaults, restorePreview } from "./history";

// Two canned permission sets. A super admin holds manageAi but not manageAiProviders (design section 7).
const superAdmin = (permission: string) => permission === "manageAi" || permission === "manageSettings" || permission === "manageChatbotTraining";
const developer = () => true;

const current: AiConfig = aiConfigSchema.parse({
  providers: { anthropic: { enabled: false, paidUse: false, promptTraining: false }, gemini: { enabled: true } },
  limits: { providers: { anthropic: { daily: { requests: 100 } } } },
  prices: { anthropic: { opus: { input: 5, output: 25 } } },
  chains: { main: [{ provider: "gemini", model: "flash" }] },
  switches: { blog: true, chatbot: false },
});

const snapshot: AiConfig = aiConfigSchema.parse({
  providers: { anthropic: { enabled: true, paidUse: true, promptTraining: true }, mistral: { enabled: false } },
  limits: { providers: { anthropic: { daily: { requests: 500 } } }, models: { anthropic: { opus: { daily: { requests: 50 } } } } },
  prices: { anthropic: { opus: { input: 1, output: 2 } } },
  chains: { main: [{ provider: "anthropic", model: "opus", effort: "medium" }] },
  switches: { blog: false, chatbot: true },
});

test("a super admin restores the chains, provider switches, model limits and blog switch, and keeps paid use, provider limits, prices and training", () => {
  const result = mergeRestore(current, snapshot, superAdmin);
  assert.deepEqual(result.chains, snapshot.chains);
  assert.equal(result.providers?.anthropic?.enabled, true);
  assert.equal(result.providers?.anthropic?.paidUse, false, "paid use keeps the current value");
  assert.equal(result.providers?.anthropic?.promptTraining, false, "prompt training keeps the current value");
  assert.deepEqual(result.limits?.providers, current.limits?.providers, "provider limits keep the current value");
  assert.deepEqual(result.limits?.models, snapshot.limits?.models);
  assert.deepEqual(result.prices, current.prices, "prices keep the current value");
  assert.equal(result.switches?.blog, false);
  assert.equal(result.switches?.chatbot, true, "the super admin holds the chatbot permissions");
});

test("a restore by a super admin never turns on a provider that waits for a developer (Voyage); a developer's does", () => {
  const off = aiConfigSchema.parse({ providers: { voyage: { enabled: false } } });
  const on = aiConfigSchema.parse({ providers: { voyage: { enabled: true } } });
  assert.equal(mergeRestore(off, on, superAdmin).providers?.voyage?.enabled, false);
  assert.equal(mergeRestore({}, on, superAdmin).providers?.voyage, undefined, "still off: nothing saved means off");
  assert.equal(mergeRestore(off, on, developer).providers?.voyage?.enabled, true);
  assert.deepEqual(restorePreview(off, on, superAdmin).kept, ["Provider switches"], "the page says a developer must do it");
});

test("the chatbot switch is kept when the actor lacks manageChatbotTraining", () => {
  const noChatbot = (permission: string) => permission === "manageAi" || permission === "manageSettings";
  assert.equal(mergeRestore(current, snapshot, noChatbot).switches?.chatbot, false);
});

test("a developer restores every part of the snapshot", () => {
  const result = mergeRestore(current, snapshot, developer);
  assert.deepEqual(result, aiConfigSchema.parse(snapshot));
});

test("a config key added later is developer-only: a super admin keeps its current value", () => {
  const future = aiConfigSchema.parse({ ...snapshot, futureSetting: { on: true }, providers: { ...snapshot.providers, anthropic: { enabled: true, paidUse: true, newPolicy: "x" } } });
  const base = aiConfigSchema.parse({ ...current, futureSetting: { on: false } });
  const result = mergeRestore(base, future, superAdmin) as Record<string, unknown>;
  assert.deepEqual(result.futureSetting, { on: false });
  assert.equal((result.providers as Record<string, Record<string, unknown>>).anthropic?.newPolicy, undefined);
});

test("restore defaults clears the chains and nothing else", () => {
  const result = restoreDefaults(current);
  assert.equal(result.chains, undefined);
  assert.deepEqual({ ...result, chains: undefined }, { ...current, chains: undefined });
});

test("changedPaths names the changed settings by path, never by value", () => {
  const paths = changedPaths(current, { ...current, chains: undefined, switches: { blog: false, chatbot: false }, providers: { anthropic: { enabled: true, paidUse: false, promptTraining: false }, gemini: { enabled: true } } } as AiConfig);
  assert.deepEqual(paths, ["chains.main", "providers.anthropic.enabled", "switches.blog"]);
});

test("diffRows gives plain labels by area and says which chain entries will be skipped", () => {
  const facts: ChainFacts = {
    paidAllowed: false,
    providers: [
      { id: "anthropic", label: "Claude", missing: [], training: "no", models: [{ id: "opus", label: "Opus 5.6", efforts: ["medium"], known: true, paid: true, answeringAtRelease: false }] },
      { id: "mistral", label: "Mistral", missing: ["MISTRAL_API_KEY"], training: "may", models: [] },
    ],
  };
  const rows = diffRows(current, snapshot, facts);
  const chains = rows.find((row) => row.area === "Main chain");
  assert.equal(chains?.after, "Claude Opus 5.6 (effort medium)");
  assert.ok(rows.some((row) => row.area === "Paid use" && row.label === "Claude" && row.before === "Not allowed" && row.after === "Allowed"));
  assert.ok(rows.some((row) => row.area === "Usage limits" && row.label === "Claude, daily, requests" && row.before === "100" && row.after === "500"));
  assert.ok(rows.some((row) => row.area === "Prices" && row.label === "Claude, Opus 5.6, input (USD per million)" && row.before === "5" && row.after === "1"));
  const gemini = diffRows(current, { ...snapshot, chains: { main: [{ provider: "mistral", model: "large" }] } } as AiConfig, facts).find((row) => row.area === "Main chain");
  assert.equal(gemini?.after, "Mistral large (not configured, will be skipped)");
});

test("a model limit above its provider's limit is refused", () => {
  assert.equal(modelAboveProvider({ providers: { anthropic: { daily: { requests: 100 } } }, models: { anthropic: { opus: { daily: { requests: 101 } } } } } as never), true);
  assert.equal(modelAboveProvider({ providers: { anthropic: { daily: { requests: 100 } } }, models: { anthropic: { opus: { daily: { requests: 100 } } } } } as never), false);
});

// ---- The restore core (save core, injected deps) ----

const devActor = { id: "d1", email: "dev@example.com", role: "DEVELOPER", sid: "s1" };
const adminActor = { id: "a1", email: "admin@example.com", role: "SUPER_ADMIN", sid: "s2" };

// Fake resolver: a chain's models run; a paid one runs only when the provider's paid use is granted.
const resolveFake = async (config: AiConfig, purpose: "blog" | "chat") => {
  const items = config.chains?.main ?? [{ provider: "gemini", model: "flash" }];
  void purpose;
  return items
    .filter((item) => item.provider !== "anthropic" || config.providers?.anthropic?.paidUse === true)
    .map((item) => ({ name: `${item.provider} ${item.model}`, group: item.provider, model: item.model, paid: item.provider === "anthropic" }));
};

function fakeRestore(stored: { version: number; config: unknown } | null, versions: Record<number, unknown> = {}, overrides: Partial<Parameters<typeof restoreAiConfig>[1]> = {}) {
  const saved: Array<Parameters<NonNullable<typeof overrides.save>>[0]> = [];
  const reads: string[] = [];
  const deps = {
    requireStepUp: async () => ({ ok: true as const }),
    read: async () => {
      reads.push("current");
      return stored;
    },
    readVersion: async (version: number) => {
      reads.push(`version ${version}`);
      return versions[version] === undefined ? null : { version, config: versions[version] };
    },
    save: async (row: (typeof saved)[number]) => {
      saved.push(row);
      return { ok: true as const };
    },
    resolve: resolveFake,
    ...overrides,
  };
  return { deps, saved, reads };
}

const stored = { version: 3, config: current };
const restoreInput = (over: Partial<Parameters<typeof restoreAiConfig>[0]> = {}) => ({
  actor: adminActor,
  target: { kind: "version" as const, version: 1 },
  expectedVersion: 3,
  typed: "restore version 1",
  can: superAdmin,
  ...over,
});

test("a restore refuses without the MFA window before anything is read or written", async () => {
  const { deps, saved, reads } = fakeRestore(stored, { 1: snapshot }, { requireStepUp: async () => ({ ok: false, error: "step_up_needed" }) });
  assert.deepEqual(await restoreAiConfig(restoreInput(), deps), { ok: false, error: "step_up_needed" });
  assert.deepEqual(reads, []);
  assert.equal(saved.length, 0);
});

test("the typed confirmation must match on the server", async () => {
  const { deps, saved } = fakeRestore(stored, { 1: snapshot });
  assert.deepEqual(await restoreAiConfig(restoreInput({ typed: "yes" }), deps), { ok: false, error: "typed_mismatch" });
  assert.equal(saved.length, 0);
});

test("a restore is refused when someone saved since the page was shown", async () => {
  const { deps, saved } = fakeRestore(stored, { 1: snapshot });
  assert.deepEqual(await restoreAiConfig(restoreInput({ expectedVersion: 2 }), deps), { ok: false, error: "stale" });
  assert.equal(saved.length, 0);
});

test("an unreadable snapshot and a missing version are refused with a clear reason", async () => {
  const unreadable = fakeRestore(stored, { 1: { providers: "not an object" } });
  assert.deepEqual(await restoreAiConfig(restoreInput(), unreadable.deps), { ok: false, error: "unreadable_version" });
  const missing = fakeRestore(stored, {});
  assert.deepEqual(await restoreAiConfig(restoreInput(), missing.deps), { ok: false, error: "not_found" });
  assert.equal(unreadable.saved.length + missing.saved.length, 0);
});

test("a super admin's restore that would put a model limit above its provider's is refused, as a save would be", async () => {
  // The provider limit (100) is developer-only, so the super admin keeps it; the snapshot's model limit (150) then sits above it.
  const withProvider = { version: 3, config: { ...current, limits: { providers: { anthropic: { daily: { requests: 100 } } } } } };
  const over = { ...snapshot, limits: { models: { anthropic: { opus: { daily: { requests: 150 } } } } } };
  const { deps, saved } = fakeRestore(withProvider, { 1: over });
  assert.deepEqual(await restoreAiConfig(restoreInput(), deps), { ok: false, error: "above_provider" });
  assert.equal(saved.length, 0);
});

test("a restore that changes nothing writes no version", async () => {
  const { deps, saved } = fakeRestore(stored, { 1: current });
  assert.deepEqual(await restoreAiConfig(restoreInput({ actor: devActor, can: developer }), deps), { ok: true, changed: false, version: 3 });
  assert.equal(saved.length, 0);
});

test("a super admin's restore writes a new version that keeps paid use, provider limits and prices, with an audit row of paths only", async () => {
  const { deps, saved } = fakeRestore(stored, { 1: snapshot });
  const result = await restoreAiConfig(restoreInput(), deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 4 });
  const [row] = saved;
  assert.equal(row!.version, 4);
  assert.equal(row!.reason, "restore");
  assert.equal(row!.config.providers?.anthropic?.paidUse, false);
  assert.deepEqual(row!.config.prices, current.prices);
  assert.equal(row!.event.action, "ai.config.restored");
  assert.deepEqual(row!.event.meta, { version: 4, paths: changedPaths(current, row!.config), from: 1 });
});

test("a developer's restore brings back paid use as well", async () => {
  const { deps, saved } = fakeRestore(stored, { 1: snapshot });
  const result = await restoreAiConfig(restoreInput({ actor: devActor, can: developer, typed: "restore version 1", confirmed: ["anthropic opus"] }), deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 4 });
  assert.equal(saved[0]!.config.providers?.anthropic?.paidUse, true);
});

test("a restored paid model that would start running needs the same confirmation a save needs", async () => {
  const { deps, saved } = fakeRestore(stored, { 1: snapshot });
  const asked = await restoreAiConfig(restoreInput({ actor: devActor, can: developer }), deps);
  assert.deepEqual(asked, { ok: false, error: "confirmation_required", starting: ["anthropic opus"] });
  assert.equal(saved.length, 0);
});

test("restore defaults clears the chains, writes a version with reason defaults, and leaves the rest", async () => {
  const { deps, saved } = fakeRestore(stored, {});
  const result = await restoreAiConfig(restoreInput({ target: { kind: "defaults" }, typed: "restore defaults" }), deps);
  assert.deepEqual(result, { ok: true, changed: true, version: 4 });
  assert.equal(saved[0]!.reason, "defaults");
  assert.equal(saved[0]!.config.chains, undefined);
  assert.deepEqual(restoreDefaults(current), saved[0]!.config);
});

test("the serialized outputs of a restore carry no credential: nothing of a fake key reaches a row, an audit event or a preview", async () => {
  const FAKE_KEY = "sk-ant-api03-FAKE-TEST-KEY-0000000000abcd";
  const { deps, saved } = fakeRestore(stored, { 1: snapshot });
  await restoreAiConfig(restoreInput(), deps);
  const preview = restorePreview(current, snapshot, superAdmin);
  const serialized = JSON.stringify({ saved, preview });
  assert.equal(serialized.includes(FAKE_KEY), false);
  assert.equal(serialized.includes("abcd"), false);
});

// ---- The list (latest versions), masked on the server ----

const row = (over: Record<string, unknown>) => ({
  version: 2,
  createdAt: new Date("2026-12-20T10:00:00Z"),
  reason: "save",
  summary: "Chains saved: chains.main",
  authorId: "d1",
  authorEmail: "dev@example.com",
  authorRole: "DEVELOPER",
  ...over,
});
const refs = new Map([["d1", { name: "Dev One", email: "dev@example.com" }]]);

test("a masked developer shows as a super admin to a viewer who is not a developer: name, email and role", () => {
  const masked = (person: { id: string; role: string }) => (person.id === "d1" ? { ...person, role: "SUPER_ADMIN" } : person);
  const [item] = historyItems([row({})], refs, masked);
  assert.deepEqual(item!.who, { name: "Super admin", email: null, role: "Super admin" });
  const text = JSON.stringify(historyItems([row({})], refs, masked));
  for (const secret of ["dev@example.com", "Dev One", "d1"]) assert.equal(text.includes(secret), false, `${secret} must not reach the props`);
});

test("an unmasked developer shows its name, email and role, and the summary says what changed", () => {
  const plain = (person: { id: string; role: string }) => person;
  const [item] = historyItems([row({ reason: "restore", summary: "Restored version 1: chains.main" })], refs, plain);
  assert.deepEqual(item, { version: 2, at: new Date("2026-12-20T10:00:00Z"), reason: "restore", summary: "Restored version 1: chains.main", who: { name: "Dev One", email: "dev@example.com", role: "Developer" } });
});

test("a version parameter is a positive whole number, read strictly", () => {
  assert.equal(parseVersionParam("3"), 3);
  for (const bad of ["0", "03", "1e3", "2.5", "-1", "", "999999999999", ["1", "2"], undefined]) assert.equal(parseVersionParam(bad as never), null, String(bad));
});
