import { test } from "node:test";
import assert from "node:assert/strict";

import { credentialKeyProblem, credentialKeyId, openSecretSet, sealSecretSet } from "./seal";

const KEY = "k".repeat(40);
const OTHER = "z".repeat(40);
const ID = { providerId: "anthropic" };

test("a missing or short key is reported, not used", () => {
  assert.equal(credentialKeyProblem(undefined), "missing");
  assert.equal(credentialKeyProblem("   "), "missing");
  assert.equal(credentialKeyProblem("x".repeat(31)), "short");
  assert.equal(credentialKeyProblem(KEY), null);
});

test("round trip opens every field back to its value", () => {
  const sealed = sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-fake-AAAA1111", ANTHROPIC_BASE_URL: "https://gw.example.com" });
  assert.deepEqual(openSecretSet(KEY, "anthropic", sealed), { ANTHROPIC_API_KEY: "sk-fake-AAAA1111", ANTHROPIC_BASE_URL: "https://gw.example.com" });
});

test("the plaintext never appears in the sealed text", () => {
  const sealed = sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-fake-CANARY9999" });
  assert.equal(sealed.includes("CANARY9999"), false);
});

test("a fresh IV per value: the same value seals differently each time", () => {
  const a = sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "same-value-1234" });
  const b = sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "same-value-1234" });
  assert.notEqual(a, b);
});

test("a value copied to another provider's row does not open", () => {
  const sealed = sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-fake-AAAA1111" });
  assert.throws(() => openSecretSet(KEY, "openai", sealed.replace('"anthropic"', '"openai"')));
  assert.throws(() => openSecretSet(KEY, "openai", sealed));
});

test("a value moved to another field name does not open", () => {
  const sealed = JSON.parse(sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-fake-AAAA1111" })) as Record<string, string>;
  const moved = JSON.stringify({ ANTHROPIC_BASE_URL: sealed.ANTHROPIC_API_KEY });
  assert.throws(() => openSecretSet(KEY, "anthropic", moved));
});

test("an altered value is refused", () => {
  const sealed = JSON.parse(sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-fake-AAAA1111" })) as Record<string, string>;
  const parts = sealed.ANTHROPIC_API_KEY.split(".");
  parts[4] = parts[4].slice(0, -2) + (parts[4].endsWith("AA") ? "BB" : "AA");
  assert.throws(() => openSecretSet(KEY, "anthropic", JSON.stringify({ ANTHROPIC_API_KEY: parts.join(".") })));
});

test("a wrong key is refused and the key id names the key that sealed it", () => {
  const sealed = sealSecretSet(KEY, "anthropic", { ANTHROPIC_API_KEY: "sk-fake-AAAA1111" });
  assert.throws(() => openSecretSet(OTHER, "anthropic", sealed));
  assert.notEqual(credentialKeyId(KEY), credentialKeyId(OTHER));
  assert.equal(credentialKeyId(KEY).length, 12);
});

test("sealing with a short key throws", () => {
  assert.throws(() => sealSecretSet("short", "anthropic", { ANTHROPIC_API_KEY: "x" }));
});
