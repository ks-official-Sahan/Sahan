import { test } from "node:test";
import assert from "node:assert/strict";

import { credentialKeyId, openSecretSet, sealSecretSet } from "@sahan-sac/ai-core/seal";

import { keyStatusOf, keyUse, reencryptCredentials, type ReencryptDeps, type ReencryptRow, type ReencryptTx } from "./reencrypt";
import type { CredentialActor } from "../credentials/core";

// Fake keys and values, written for this test. The canary must never reach a result or an audit row.
const CURRENT = "c".repeat(40);
const PREVIOUS = "p".repeat(40);
const UNKNOWN = "u".repeat(40);
const CANARY = "sk-CANARY-fake-4321";

const dev: CredentialActor = { id: "u-dev", email: "dev@e2e.test", role: "DEVELOPER", sid: "s1", canReveal: true };
const owner: CredentialActor = { id: "u-owner", email: "owner@e2e.test", role: "SUPER_ADMIN", sid: "s2", canReveal: false };

class FakeStore {
  rows = new Map<string, { sealed: string }>();
  audit: unknown[] = [];
  transactions = 0;
  /** Runs once, after the first list: stands in for a save made by someone else at the same moment. */
  afterList: (() => void) | null = null;
  async transaction<T>(fn: (tx: ReencryptTx) => Promise<T>): Promise<T> {
    this.transactions += 1;
    const tx: ReencryptTx = {
      list: async (): Promise<ReencryptRow[]> => {
        const rows = [...this.rows].map(([providerId, row]) => ({ providerId, sealed: row.sealed }));
        const hook = this.afterList;
        this.afterList = null;
        hook?.();
        return rows;
      },
      replaceSealed: async (providerId, expected, sealed) => {
        if (this.rows.get(providerId)?.sealed !== expected) return false;
        this.rows.set(providerId, { sealed });
        return true;
      },
      audit: async (event) => void this.audit.push(event),
    };
    return fn(tx);
  }
}

function deps(store = new FakeStore(), overrides: Partial<ReencryptDeps> = {}): { deps: ReencryptDeps; store: FakeStore } {
  const base: ReencryptDeps = { secret: CURRENT, previousSecret: PREVIOUS, requireStepUp: async () => ({ ok: true }), store };
  return { deps: { ...base, ...overrides }, store };
}

test("only a developer may re-encrypt, and the step-up check runs before any row is read", async () => {
  const d = deps();
  d.store.rows.set("anthropic", { sealed: sealSecretSet(PREVIOUS, "anthropic", { ANTHROPIC_API_KEY: CANARY }) });
  const result = await reencryptCredentials({ actor: owner }, d.deps);
  assert.deepEqual(result, { ok: false, error: "not_allowed" });
  assert.equal(d.store.transactions, 0);
});

test("a refused step-up writes nothing", async () => {
  const d = deps(new FakeStore(), { requireStepUp: async () => ({ ok: false, error: "step_up_needed" }) });
  d.store.rows.set("anthropic", { sealed: sealSecretSet(PREVIOUS, "anthropic", { ANTHROPIC_API_KEY: CANARY }) });
  const result = await reencryptCredentials({ actor: dev }, d.deps);
  assert.deepEqual(result, { ok: false, error: "step_up_needed" });
  assert.equal(d.store.transactions, 0);
});

test("a missing current key refuses the run", async () => {
  const d = deps(new FakeStore(), { secret: "short" });
  assert.deepEqual(await reencryptCredentials({ actor: dev }, d.deps), { ok: false, error: "key_unavailable" });
});

test("rows sealed with the previous key are resealed with the current one, in one audited transaction", async () => {
  const d = deps();
  d.store.rows.set("anthropic", { sealed: sealSecretSet(PREVIOUS, "anthropic", { ANTHROPIC_API_KEY: CANARY, ANTHROPIC_BASE_URL: "https://gw.example.com" }) });
  d.store.rows.set("openai", { sealed: sealSecretSet(CURRENT, "openai", { OPENAI_API_KEY: "sk-fake-CUR1111" }) });

  const result = await reencryptCredentials({ actor: dev }, d.deps);

  assert.deepEqual(result, { ok: true, resealed: ["anthropic"], current: ["openai"], unreadable: [], changed: [] });
  assert.equal(d.store.transactions, 1);
  assert.deepEqual(openSecretSet(CURRENT, "anthropic", d.store.rows.get("anthropic")!.sealed), { ANTHROPIC_API_KEY: CANARY, ANTHROPIC_BASE_URL: "https://gw.example.com" });
  assert.equal(d.store.audit.length, 1);
  const audit = JSON.stringify(d.store.audit[0]);
  assert.ok(audit.includes("anthropic"));
  assert.ok(!audit.includes(CANARY));
  assert.ok(!audit.includes(credentialKeyId(CURRENT)));
  assert.ok(!audit.includes(credentialKeyId(PREVIOUS)));
});

test("a row that opens with neither key is left untouched and named", async () => {
  const d = deps();
  const stranded = sealSecretSet(UNKNOWN, "anthropic", { ANTHROPIC_API_KEY: CANARY });
  d.store.rows.set("anthropic", { sealed: stranded });
  const result = await reencryptCredentials({ actor: dev }, d.deps);
  assert.deepEqual(result, { ok: true, resealed: [], current: [], unreadable: ["anthropic"], changed: [] });
  assert.equal(d.store.rows.get("anthropic")!.sealed, stranded);
  assert.equal(d.store.audit.length, 0, "no mutation, so no audit row");
});

test("a save made while the run is reading is never overwritten", async () => {
  const d = deps();
  d.store.rows.set("anthropic", { sealed: sealSecretSet(PREVIOUS, "anthropic", { ANTHROPIC_API_KEY: "sk-old-OLD2222" }) });
  const saved = sealSecretSet(CURRENT, "anthropic", { ANTHROPIC_API_KEY: "sk-new-NEW3333" });
  d.store.afterList = () => d.store.rows.set("anthropic", { sealed: saved });

  const result = await reencryptCredentials({ actor: dev }, d.deps);

  assert.deepEqual(result, { ok: true, resealed: [], current: [], unreadable: [], changed: ["anthropic"] });
  assert.equal(d.store.rows.get("anthropic")!.sealed, saved);
});

test("running it again is harmless: the second run reseals nothing", async () => {
  const d = deps();
  d.store.rows.set("anthropic", { sealed: sealSecretSet(PREVIOUS, "anthropic", { ANTHROPIC_API_KEY: CANARY }) });
  await reencryptCredentials({ actor: dev }, d.deps);
  const again = await reencryptCredentials({ actor: dev }, d.deps);
  assert.deepEqual(again, { ok: true, resealed: [], current: ["anthropic"], unreadable: [], changed: [] });
  assert.equal(d.store.audit.length, 1, "only the first run changed anything");
});

test("keyUse reports, from key ids alone, which rows still need the previous key and which open with neither", () => {
  const rows = [
    { providerId: "anthropic", sealed: sealSecretSet(PREVIOUS, "anthropic", { ANTHROPIC_API_KEY: CANARY }) },
    { providerId: "openai", sealed: sealSecretSet(CURRENT, "openai", { OPENAI_API_KEY: "sk-fake-CUR1111" }) },
    { providerId: "gemini", sealed: sealSecretSet(UNKNOWN, "gemini", { GEMINI_API_KEY: "sk-fake-UNK2222" }) },
    { providerId: "groq", sealed: "not json" },
  ];
  assert.deepEqual(keyUse(rows, CURRENT, PREVIOUS), { needsPrevious: ["anthropic"], unopenable: ["gemini", "groq"] });
  assert.deepEqual(keyUse(rows.slice(1, 2), CURRENT, null), { needsPrevious: [], unopenable: [] });
});

test("keyStatusOf says whether the previous key can be removed, and names sets that open with neither key", () => {
  const rows = [
    { providerId: "anthropic", sealed: sealSecretSet(PREVIOUS, "anthropic", { ANTHROPIC_API_KEY: CANARY }) },
    { providerId: "gemini", sealed: sealSecretSet(UNKNOWN, "gemini", { GEMINI_API_KEY: "sk-fake-UNK2222" }) },
  ];
  assert.deepEqual(keyStatusOf(rows, CURRENT, PREVIOUS), { keyProblem: null, previousSet: true, previousProblem: null, readFailed: false, removable: false, needsPrevious: ["anthropic"], unopenable: ["gemini"] });
  assert.deepEqual(keyStatusOf(rows.slice(1), CURRENT, undefined), { keyProblem: null, previousSet: false, previousProblem: null, readFailed: false, removable: false, needsPrevious: [], unopenable: ["gemini"] });
  assert.deepEqual(keyStatusOf(rows.slice(0, 1), CURRENT, CURRENT).needsPrevious, [], "the same key twice is no previous key");
  assert.equal(keyStatusOf([], CURRENT, CURRENT).removable, true, "a copy of the current key is never needed");
  assert.equal(keyStatusOf(rows, CURRENT, "short").previousProblem, "short");
  assert.equal(keyStatusOf(rows, undefined, PREVIOUS).keyProblem, "missing");
});

test("keyStatusOf never says the previous key can be removed when the saved sets could not be read", () => {
  const status = keyStatusOf(null, CURRENT, PREVIOUS);
  assert.equal(status.readFailed, true);
  assert.equal(status.removable, false);
  assert.deepEqual(status.needsPrevious, []);
  assert.equal(keyStatusOf([], CURRENT, PREVIOUS).removable, true, "an empty, readable table: nothing needs it");
});
