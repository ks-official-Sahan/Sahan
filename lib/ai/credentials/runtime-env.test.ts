import { test } from "node:test";
import assert from "node:assert/strict";

import { sealSecretSet } from "@sahan-sac/ai-core/seal";

import { applySavedCredentials } from "./runtime-env";

const KEY = "r".repeat(40);
const base = { ANTHROPIC_API_KEY: "env-key", ANTHROPIC_BASE_URL: "https://env.example.com", OPENAI_API_KEY: "env-openai" } as Record<string, string | undefined>;

test("with a valid key, a saved set replaces that provider's environment fields and its addresses are listed for the fetch guard", async () => {
  const rows = [{ providerId: "anthropic", sealed: sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "saved-key-1234", ANTHROPIC_BASE_URL: "https://gw.example.com" }) }];
  const result = await applySavedCredentials(base as never, { secret: KEY, rows, addressCheck: async () => undefined });
  assert.equal(result.env.ANTHROPIC_API_KEY, "saved-key-1234");
  assert.equal(result.env.ANTHROPIC_BASE_URL, "https://gw.example.com");
  assert.equal(result.env.OPENAI_API_KEY, "env-openai");
  assert.deepEqual([...result.savedOrigins], ["https://gw.example.com"]);
});

test("a set that does not open keeps the environment's fields and is reported", async () => {
  const rows = [{ providerId: "anthropic", sealed: sealSecretSet("q".repeat(40), "anthropic", { ANTHROPIC_API_KEY: "other" }) }];
  const result = await applySavedCredentials(base as never, { secret: KEY, rows, addressCheck: async () => undefined });
  assert.equal(result.env.ANTHROPIC_API_KEY, "env-key");
  assert.deepEqual(result.unreadable, ["anthropic"]);
});

test("a saved address that fails the check drops that saved set and keeps the environment's", async () => {
  const rows = [{ providerId: "anthropic", sealed: sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "saved-key-1234", ANTHROPIC_BASE_URL: "https://10.0.0.5" }) }];
  const result = await applySavedCredentials(base as never, {
    secret: KEY,
    rows,
    addressCheck: async () => {
      throw new Error("private");
    },
  });
  assert.equal(result.env.ANTHROPIC_API_KEY, "env-key");
  assert.deepEqual(result.refused, ["anthropic"]);
  assert.equal(result.savedOrigins.size, 0);
});

test("without a valid key nothing is opened and the environment stands", async () => {
  const rows = [{ providerId: "anthropic", sealed: sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "saved-key-1234" }) }];
  const result = await applySavedCredentials(base as never, { secret: "short", rows, addressCheck: async () => undefined });
  assert.equal(result.env.ANTHROPIC_API_KEY, "env-key");
  assert.equal(result.keyProblem, "short");
  assert.deepEqual(result.unreadable, ["anthropic"], "saved sets exist, so they are reported as unreadable");
});

test("without a valid key, only saved sets that exist are reported; with none saved, nothing is reported", async () => {
  const none = await applySavedCredentials(base as never, { secret: undefined, rows: [], addressCheck: async () => undefined });
  assert.equal(none.keyProblem, "missing");
  assert.deepEqual(none.unreadable, []);
});

test("a saved credential never grants paid use: the paid switch and the other variables are untouched", async () => {
  const rows = [{ providerId: "anthropic", sealed: sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "saved-key-1234" }) }];
  const env = { ...base, AI_ALLOW_PAID: false } as never;
  const result = await applySavedCredentials(env, { secret: KEY, rows, addressCheck: async () => undefined });
  assert.equal(result.env.AI_ALLOW_PAID, false);
});

test("a set sealed with the previous key still opens while it is configured, and an unreadable one falls back to the environment", async () => {
  const OLD = "o".repeat(40);
  const rows = [{ providerId: "anthropic", sealed: sealSecretSet(OLD, "anthropic", { ANTHROPIC_API_KEY: "saved-old-1234" }) }];
  const without = await applySavedCredentials(base as never, { secret: KEY, rows, addressCheck: async () => undefined });
  assert.equal(without.env.ANTHROPIC_API_KEY, "env-key", "an unreadable saved set falls back to the environment's key");
  assert.deepEqual(without.unreadable, ["anthropic"]);
  const withPrevious = await applySavedCredentials(base as never, { secret: KEY, previousSecret: OLD, rows, addressCheck: async () => undefined });
  assert.equal(withPrevious.env.ANTHROPIC_API_KEY, "saved-old-1234");
  assert.deepEqual(withPrevious.unreadable, []);
});

// Ticket #151: the two Claude keys never share a credential set. Each saved set replaces only its own fields.
test("a saved second-key set changes neither the first key nor its address", async () => {
  const env = { ANTHROPIC_API_KEY: "env-key", ANTHROPIC_BASE_URL: "https://env.example.com", ANTHROPIC_API_KEY_2: "env-second" } as Record<string, string | undefined>;
  const rows = [{ providerId: "anthropic-2", sealed: sealSecretSet(KEY, "anthropic-2", { ANTHROPIC_API_KEY_2: "saved-second-1234" }) }];
  const result = await applySavedCredentials(env as never, { secret: KEY, rows, addressCheck: async () => undefined });
  assert.equal(result.env.ANTHROPIC_API_KEY, "env-key");
  assert.equal(result.env.ANTHROPIC_BASE_URL, "https://env.example.com");
  assert.equal(result.env.ANTHROPIC_API_KEY_2, "saved-second-1234");
  assert.deepEqual([...result.savedOrigins], []);
});

test("a saved first-key set (with its address) leaves the second key's value alone, and both saved sets combine", async () => {
  const env = { ANTHROPIC_API_KEY: "env-key", ANTHROPIC_BASE_URL: "https://env.example.com", ANTHROPIC_API_KEY_2: "env-second" } as Record<string, string | undefined>;
  const first = { providerId: "anthropic", sealed: sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "saved-first-1234", ANTHROPIC_BASE_URL: "https://gw.example.com" }) };
  const second = { providerId: "anthropic-2", sealed: sealSecretSet(KEY, "anthropic-2", { ANTHROPIC_API_KEY_2: "saved-second-1234" }) };
  const onlyFirst = await applySavedCredentials(env as never, { secret: KEY, rows: [first], addressCheck: async () => undefined });
  assert.equal(onlyFirst.env.ANTHROPIC_API_KEY_2, "env-second");
  const both = await applySavedCredentials(env as never, { secret: KEY, rows: [first, second], addressCheck: async () => undefined });
  assert.equal(both.env.ANTHROPIC_API_KEY, "saved-first-1234");
  assert.equal(both.env.ANTHROPIC_BASE_URL, "https://gw.example.com");
  assert.equal(both.env.ANTHROPIC_API_KEY_2, "saved-second-1234");
});
