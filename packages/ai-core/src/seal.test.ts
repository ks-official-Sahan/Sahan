import { test } from "node:test";
import assert from "node:assert/strict";

import { credentialKeyProblem, credentialKeyId, credentialKeys, openSecretSet, openSecretSetWithKeys, previousKeyProblem, sealSecretSet, sealedKeyIds } from "./seal";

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

test("a set sealed with the previous key opens while that key is listed, and names its key id", () => {
  const OLD = "o".repeat(40);
  const sealed = sealSecretSet(OLD, "anthropic", { ANTHROPIC_API_KEY: "sk-fake-OLD11112222" });
  assert.throws(() => openSecretSetWithKeys([KEY], "anthropic", sealed));
  assert.deepEqual(openSecretSetWithKeys([KEY, OLD], "anthropic", sealed), { ANTHROPIC_API_KEY: "sk-fake-OLD11112222" });
  assert.deepEqual(sealedKeyIds(sealed), [credentialKeyId(OLD)]);
});

test("credentialKeys lists the current key and a valid previous one, once each", () => {
  assert.deepEqual(credentialKeys(KEY, undefined), [KEY]);
  assert.deepEqual(credentialKeys(KEY, "short"), [KEY]);
  assert.deepEqual(credentialKeys(KEY, KEY), [KEY]);
  assert.deepEqual(credentialKeys(KEY, OTHER), [KEY, OTHER]);
});

test("a previous key that is too short is reported", () => {
  assert.equal(previousKeyProblem(undefined), null);
  assert.equal(previousKeyProblem("x".repeat(31)), "short");
  assert.equal(previousKeyProblem(OTHER), null);
});

test("a shortened tag is refused, so a seal is never checked with less than 16 bytes", () => {
  const stored = JSON.parse(sealSecretSet(KEY, "groq", { GROQ_API_KEY: "gsk-fake-1234" })) as Record<string, string>;
  const parts = stored.GROQ_API_KEY!.split(".");
  parts[3] = Buffer.from(parts[3]!, "base64url").subarray(0, 4).toString("base64url");
  assert.throws(() => openSecretSet(KEY, "groq", JSON.stringify({ GROQ_API_KEY: parts.join(".") })));
});
