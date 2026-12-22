import { test } from "node:test";
import assert from "node:assert/strict";

import { credentialKeyId, sealSecretSet } from "@sahan-sac/ai-core/seal";
import type { CredentialCheck } from "@sahan-sac/ai-core/credentials";

import { credentialView, openAll, removeCredential, storedFieldNames, revealCredential, saveCredential, type CredentialActor, type CredentialDeps, type CredentialStore, type CredentialTx } from "./core";

// Fake key and values, written for this test. The canary must never show up in a result, an audit event or a view.
const KEY = "t".repeat(40);
const CANARY = "sk-CANARY-fake-9876";
const WRITTEN_STEP = { ok: true as const };

class FakeStore implements CredentialStore {
  rows = new Map<string, { sealed: string; hints: Record<string, string>; updatedById: string | null; updatedAt: Date }>();
  audit: unknown[] = [];
  reads = 0;
  async get(providerId: string) {
    this.reads += 1;
    const row = this.rows.get(providerId);
    return row ? { ...row } : null;
  }
  async transaction<T>(fn: (tx: CredentialTx) => Promise<T>): Promise<T> {
    const rows = new Map(this.rows);
    const staged: unknown[] = [];
    const tx: CredentialTx = {
      put: async (providerId, row) => void rows.set(providerId, { ...row, updatedAt: new Date() }),
      remove: async (providerId) => rows.delete(providerId),
      audit: async (event) => void staged.push(event),
    };
    const out = await fn(tx);
    this.rows = rows;
    this.audit.push(...staged);
    return out;
  }
}

const dev: CredentialActor = { id: "u-dev", email: "dev@e2e.test", role: "DEVELOPER", sid: "s1", canReveal: true };
const owner: CredentialActor = { id: "u-owner", email: "owner@e2e.test", role: "SUPER_ADMIN", sid: "s2", canReveal: false };

function deps(overrides: Partial<CredentialDeps> = {}, store = new FakeStore()): { deps: CredentialDeps; store: FakeStore; checks: string[] } {
  const checks: string[] = [];
  const base: CredentialDeps = {
    secret: KEY,
    requireStepUp: async () => WRITTEN_STEP,
    store,
    check: async (providerId): Promise<CredentialCheck> => {
      checks.push(providerId);
      return { status: "ok", reason: "ok" };
    },
    assertAddress: async () => undefined,
    labelOf: (providerId) => (providerId === "anthropic" ? "Anthropic (Claude)" : providerId === "anthropic-2" ? "Claude (second key)" : providerId === "voyage" ? "Voyage" : null),
    environmentConfigured: () => true,
  };
  return { deps: { ...base, ...overrides }, store, checks };
}

const fullDev = { ANTHROPIC_API_KEY: CANARY };
const saveDev = (values: Record<string, string>, d: CredentialDeps, acceptFailedCheck = false) =>
  saveCredential({ actor: dev, providerId: "anthropic", values, acceptFailedCheck }, d);

test("super admin: a save needs the complete set, and a stored value is never reused", async () => {
  const { deps: d, store } = deps();
  await store.transaction(async (tx) => tx.put("anthropic", { sealed: sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-old-1234" }), hints: { ANTHROPIC_API_KEY: "1234" }, updatedById: "x" }));
  const partial = await saveCredential({ actor: owner, providerId: "anthropic", values: { ANTHROPIC_BASE_URL: "https://gw.example.com" }, acceptFailedCheck: false }, d);
  assert.deepEqual(partial, { ok: false, error: "incomplete" });
  assert.equal(store.reads, 0, "a super admin's save never reads the stored set");
});

test("super admin: the result of a save carries no value, hint or length", async () => {
  const { deps: d } = deps();
  const result = await saveCredential({ actor: owner, providerId: "anthropic", values: { ANTHROPIC_API_KEY: CANARY }, acceptFailedCheck: false }, d);
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(result).includes("9876"), false);
});

test("a developer's blank secret keeps the stored one; an address without the secrets is refused", async () => {
  const { deps: d, store } = deps();
  await store.transaction(async (tx) => tx.put("anthropic", { sealed: sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-old-1234" }), hints: { ANTHROPIC_API_KEY: "1234" }, updatedById: "x" }));
  const keepKey = await saveDev({ ANTHROPIC_BASE_URL: "" }, d);
  assert.equal(keepKey.ok, true, "nothing but a blank secret: the stored one stays");
  const addressOnly = await saveDev({ ANTHROPIC_BASE_URL: "https://gw.example.com" }, d);
  assert.deepEqual(addressOnly, { ok: false, error: "secrets_needed" });
});

test("a refused step-up saves nothing and checks nothing", async () => {
  const { deps: d, store, checks } = deps({ requireStepUp: async () => ({ ok: false, error: "step_up_needed" }) });
  assert.deepEqual(await saveDev(fullDev, d), { ok: false, error: "step_up_needed" });
  assert.equal(store.rows.size, 0);
  assert.equal(checks.length, 0);
});

test("without a valid key, saving is refused with the reason", async () => {
  const { deps: d, store } = deps({ secret: "short" });
  assert.deepEqual(await saveDev(fullDev, d), { ok: false, error: "key_unavailable", reason: "short" });
  assert.equal(store.rows.size, 0);
});

test("a failed free check needs a second confirmation before it saves", async () => {
  const { deps: d, store } = deps({ check: async () => ({ status: "failed", reason: "http_401" }) });
  const first = await saveDev(fullDev, d);
  assert.deepEqual(first, { ok: false, error: "check_failed", check: { status: "failed", reason: "http_401" } });
  assert.equal(store.rows.size, 0);
  const second = await saveDev(fullDev, d, true);
  assert.equal(second.ok, true);
  assert.equal(store.rows.size, 1);
});

test("an address refused on save writes nothing", async () => {
  const { deps: d, store } = deps({ assertAddress: async () => { throw new Error("private"); } });
  assert.deepEqual(await saveDev({ ...fullDev, ANTHROPIC_BASE_URL: "https://10.0.0.5" }, d), { ok: false, error: "address_refused" });
  assert.equal(store.rows.size, 0);
});

test("the saved row is sealed, carries last-4 hints for secrets only, and the audit row names fields, never values", async () => {
  const { deps: d, store } = deps();
  await saveDev({ ...fullDev, ANTHROPIC_BASE_URL: "https://gw.example.com" }, d);
  const row = store.rows.get("anthropic")!;
  assert.equal(row.sealed.includes("CANARY"), false);
  assert.deepEqual(row.hints, { ANTHROPIC_API_KEY: "9876" });
  assert.equal(store.audit.length, 1);
  const audit = JSON.stringify(store.audit);
  assert.equal(audit.includes("9876"), false);
  assert.equal(audit.includes(CANARY), false);
  assert.match(audit, /ai\.credential\.saved/);
  assert.match(audit, /ANTHROPIC_BASE_URL/);
});

test("the audit row is written in the same transaction: when it fails, the save does not happen", async () => {
  const store = new FakeStore();
  const original = store.transaction.bind(store);
  store.transaction = (fn) =>
    original(async (tx) => {
      await tx.put("anthropic", { sealed: "{}", hints: {}, updatedById: null });
      return fn({ ...tx, audit: async () => { throw new Error("audit down"); } });
    });
  const { deps: d } = deps({}, store);
  await assert.rejects(() => saveDev(fullDev, d), /audit down/);
  assert.equal(store.rows.size, 0);
});

test("reveal: only a developer, after the window, and the value comes back only once the audit row is written", async () => {
  const { deps: d, store } = deps();
  await saveDev(fullDev, d);
  assert.deepEqual(await revealCredential({ actor: owner, providerId: "anthropic", field: "ANTHROPIC_API_KEY" }, d), { ok: false, error: "not_allowed" });
  const stepUpRefused = deps({ requireStepUp: async () => ({ ok: false, error: "step_up_needed" }), }, store);
  assert.deepEqual(await revealCredential({ actor: dev, providerId: "anthropic", field: "ANTHROPIC_API_KEY" }, stepUpRefused.deps), { ok: false, error: "step_up_needed" });
  const ok = await revealCredential({ actor: dev, providerId: "anthropic", field: "ANTHROPIC_API_KEY" }, d);
  assert.deepEqual(ok, { ok: true, value: CANARY });
  assert.match(JSON.stringify(store.audit.at(-1)), /ai\.credential\.revealed/);
  assert.equal(JSON.stringify(store.audit.at(-1)).includes(CANARY), false);
});

test("reveal: when the audit row cannot be written, nothing is revealed", async () => {
  const store = new FakeStore();
  await saveDev(fullDev, deps({}, store).deps);
  const original = store.transaction.bind(store);
  store.transaction = (fn) => original((tx) => fn({ ...tx, audit: async () => { throw new Error("audit down"); } }));
  const result = await revealCredential({ actor: dev, providerId: "anthropic", field: "ANTHROPIC_API_KEY" }, deps({}, store).deps);
  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(result).includes(CANARY), false);
});

test("remove: the typed name must match exactly, and only the saved row goes", async () => {
  const { deps: d, store } = deps();
  await saveDev(fullDev, d);
  assert.deepEqual(await removeCredential({ actor: owner, providerId: "anthropic", typedName: "anthropic" }, d), { ok: false, error: "typed_mismatch" });
  assert.equal(store.rows.size, 1);
  const done = await removeCredential({ actor: owner, providerId: "anthropic", typedName: "Anthropic (Claude)" }, d);
  assert.deepEqual(done, { ok: true, takesOver: "environment" });
  assert.equal(store.rows.size, 0);
  assert.match(JSON.stringify(store.audit.at(-1)), /ai\.credential\.removed/);
});

test("remove says the provider stops when no environment key exists", async () => {
  const { deps: d, store } = deps({ environmentConfigured: () => false });
  await saveDev(fullDev, d);
  assert.deepEqual(await removeCredential({ actor: owner, providerId: "anthropic", typedName: "Anthropic (Claude)" }, d), { ok: true, takesOver: "nothing" });
  assert.equal(store.rows.size, 0);
});

test("the view: a super admin sees configured and where from, never a hint; a developer sees last-4 for secrets", () => {
  const stored = { fields: ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"], hints: { ANTHROPIC_API_KEY: "9876" }, updatedAt: new Date(0) };
  const asOwner = credentialView({ providerId: "anthropic", stored, environmentConfigured: true, canReveal: false });
  assert.equal(asOwner.source, "saved");
  assert.equal(JSON.stringify(asOwner).includes("9876"), false);
  assert.equal(asOwner.fields.every((field) => field.hint === null), true);
  const asDev = credentialView({ providerId: "anthropic", stored, environmentConfigured: true, canReveal: true });
  assert.equal(asDev.fields.find((field) => field.name === "ANTHROPIC_API_KEY")!.hint, "9876");
  assert.equal(credentialView({ providerId: "anthropic", stored: null, environmentConfigured: true, canReveal: true }).source, "environment");
  assert.equal(credentialView({ providerId: "anthropic", stored: null, environmentConfigured: false, canReveal: true }).source, "none");
});

test("openAll opens every saved set, and a set sealed with another key is reported, not used", () => {
  const good = sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: CANARY });
  const other = sealSecretSet("u".repeat(40), "openai", { OPENAI_API_KEY: "sk-other-1111" });
  const result = openAll([KEY], [
    { providerId: "anthropic", sealed: good },
    { providerId: "openai", sealed: other },
  ]);
  assert.deepEqual(result.values, { anthropic: { ANTHROPIC_API_KEY: CANARY } });
  assert.deepEqual(result.unreadable, ["openai"]);
  assert.equal(credentialKeyId(KEY).length, 12);
});

test("a developer may save a keyless gateway: an address with an optional secret left blank and nothing stored is fine", async () => {
  const { deps: d, store } = deps();
  const result = await saveCredential(
    { actor: dev, providerId: "custom", values: { AI_CUSTOM_BASE_URL: "https://gw.example.com/v1" }, acceptFailedCheck: false },
    { ...d, labelOf: (id) => (id === "custom" ? "Custom OpenAI-compatible" : null) },
  );
  assert.equal(result.ok, true);
  assert.equal(store.rows.get("custom") !== undefined, true);
});

test("a developer's address change refuses when a stored secret would otherwise be kept", async () => {
  const { deps: d, store } = deps();
  await store.transaction(async (tx) => tx.put("custom", { sealed: sealSecretSet(KEY, "custom", { AI_CUSTOM_BASE_URL: "https://old.example.com", AI_CUSTOM_API_KEY: "sk-stored-1234" }), hints: { AI_CUSTOM_API_KEY: "1234" }, updatedById: "x" }));
  const result = await saveCredential(
    { actor: dev, providerId: "custom", values: { AI_CUSTOM_BASE_URL: "https://new.example.com/v1" }, acceptFailedCheck: false },
    { ...d, labelOf: (id) => (id === "custom" ? "Custom OpenAI-compatible" : null) },
  );
  assert.deepEqual(result, { ok: false, error: "secrets_needed" });
});

test("a developer can replace a set that cannot be opened by entering the whole set", async () => {
  const { deps: d, store } = deps();
  await store.transaction(async (tx) => tx.put("anthropic", { sealed: sealSecretSet("q".repeat(40), "anthropic", { ANTHROPIC_API_KEY: "other-key-9999" }), hints: {}, updatedById: "x" }));
  const replaced = await saveDev(fullDev, d);
  assert.equal(replaced.ok, true);
  assert.equal(store.rows.get("anthropic")!.hints.ANTHROPIC_API_KEY, "9876");
});

test("a developer with an unopenable set and an incomplete submission gets unreadable, and nothing is written", async () => {
  const { deps: d, store } = deps();
  await store.transaction(async (tx) => tx.put("anthropic", { sealed: sealSecretSet("q".repeat(40), "anthropic", { ANTHROPIC_API_KEY: "other-key-9999" }), hints: {}, updatedById: "x" }));
  const result = await saveDev({ ANTHROPIC_BASE_URL: "https://gw.example.com" }, d);
  assert.deepEqual(result, { ok: false, error: "unreadable" });
  assert.equal(store.rows.get("anthropic")!.hints.ANTHROPIC_API_KEY, undefined, "the unopenable row is untouched");
});

test("a damaged stored row lists no fields, so the Providers page shows it and Remove still works", async () => {
  const { deps: d, store } = deps();
  await store.transaction(async (tx) => tx.put("anthropic", { sealed: "{not json", hints: {}, updatedById: "x" }));
  assert.deepEqual(storedFieldNames({ sealed: "{not json", hints: {}, updatedById: null, updatedAt: new Date(0) }), []);
  assert.deepEqual(await removeCredential({ actor: owner, providerId: "anthropic", typedName: "Anthropic (Claude)" }, d), { ok: true, takesOver: "environment" });
  assert.equal(store.rows.size, 0);
});

// Ticket #151: a subscription token is refused for both Claude entries, and each key saves on its own.
const SUBSCRIPTION = "  sk-ant-oat01-fake-subscription-token";

test("a Claude subscription token is refused for either Claude entry: nothing is written and nothing is checked", async () => {
  for (const providerId of ["anthropic", "anthropic-2"]) {
    const { deps: d, store, checks } = deps();
    const variable = providerId === "anthropic" ? "ANTHROPIC_API_KEY" : "ANTHROPIC_API_KEY_2";
    const result = await saveCredential({ actor: dev, providerId, values: { [variable]: SUBSCRIPTION }, acceptFailedCheck: true }, d);
    assert.deepEqual(result, { ok: false, error: "subscription_token" });
    assert.equal(store.rows.size, 0);
    assert.deepEqual(checks, []);
    assert.deepEqual(store.audit, []);
  }
});

test("the second Claude key saves under its own provider id, with its own audit row", async () => {
  const { deps: d, store } = deps();
  const result = await saveCredential({ actor: dev, providerId: "anthropic-2", values: { ANTHROPIC_API_KEY_2: "sk-ant-api03-fake-second-key" }, acceptFailedCheck: false }, d);
  assert.equal(result.ok, true);
  assert.equal(store.rows.has("anthropic-2"), true);
  assert.equal(store.rows.has("anthropic"), false);
  assert.deepEqual((store.audit[0] as { meta: { provider: string } }).meta.provider, "anthropic-2");
});
