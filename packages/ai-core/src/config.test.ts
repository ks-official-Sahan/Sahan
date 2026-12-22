import assert from "node:assert/strict";
import { test } from "node:test";

import { aiConfigSchema, resolveChain, type ChainCandidate } from "./config";

const candidates: ChainCandidate[] = [
  { id: "gemini", paid: false, missing: [], name: "gemini", model: "g-model" },
  { id: "anthropic", paid: true, missing: [], name: "anthropic", model: "a-model" },
  { id: "mistral", paid: false, missing: ["MISTRAL_API_KEY"], name: null, model: null },
  { id: "groq", paid: false, missing: [], name: "groq", model: "q-model" },
];

test("absent switches mean on: every configured free provider enters in built-in order, paid last", () => {
  const { entries, skipped } = resolveChain({ candidates, config: {}, paidAllowed: true });
  assert.deepEqual(entries.map((e) => e.group), ["gemini", "groq", "anthropic"]);
  assert.deepEqual(entries[0], { name: "gemini", group: "gemini", model: "g-model" });
  assert.deepEqual(skipped, [{ provider: "mistral", model: null, reason: "not_configured" }]);
});

test("a switched-off provider is skipped with reason off, even when configured", () => {
  const { entries, skipped } = resolveChain({ candidates, config: { providers: { groq: { enabled: false } } }, paidAllowed: true });
  assert.deepEqual(entries.map((e) => e.group), ["gemini", "anthropic"]);
  assert.deepEqual(skipped.find((s) => s.provider === "groq"), { provider: "groq", model: "q-model", reason: "off" });
});

test("a paid provider never enters without the paid permission", () => {
  const { entries, skipped } = resolveChain({ candidates, config: {}, paidAllowed: false });
  assert.equal(entries.some((e) => e.group === "anthropic"), false);
  assert.deepEqual(skipped.find((s) => s.provider === "anthropic"), { provider: "anthropic", model: "a-model", reason: "needs_paid_use" });
});

test("a candidate that is in no chain is allowed (no model needed)", () => {
  const extra: ChainCandidate[] = [{ id: "voyage", paid: false, missing: ["VOYAGE_API_KEY"], name: null, model: null }];
  const { entries, skipped } = resolveChain({ candidates: extra, config: { providers: { voyage: { enabled: false } } }, paidAllowed: true });
  assert.deepEqual(entries, []);
  assert.deepEqual(skipped, [{ provider: "voyage", model: null, reason: "off" }]);
});

test("unknown keys survive a parse, so a later save can write them back", () => {
  const parsed = aiConfigSchema.parse({ providers: { groq: { enabled: false, note: "x" } }, futureKey: { a: 1 } });
  assert.deepEqual(parsed, { providers: { groq: { enabled: false, note: "x" } }, futureKey: { a: 1 } });
});

test("a value of the wrong type fails the schema", () => {
  assert.equal(aiConfigSchema.safeParse({ providers: { groq: { enabled: "no" } } }).success, false);
});

test("Voyage's switch starts off: no entry means blocked until a developer allows it", async () => {
  const { providerOn } = await import("./config");
  assert.equal(providerOn({}, "voyage"), false);
  assert.equal(providerOn({ providers: { voyage: { enabled: true } } }, "voyage"), true);
  assert.equal(providerOn({}, "groq"), true);
});
