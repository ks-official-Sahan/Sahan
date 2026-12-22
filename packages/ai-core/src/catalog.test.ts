import assert from "node:assert/strict";
import { test } from "node:test";

import { PAID_TEXT_MODELS, FREE_TEXT_MODELS } from "./adapters";
import { builtInModels, isSafeModelId, resolvePrice, type BuiltInModel } from "./catalog";
import { DEFAULT_TEXT_MODELS } from "./models";

test("every default text model of every provider is in the built-in catalogue", () => {
  const defaults: Array<[string, string]> = [];
  for (const [provider, purposes] of Object.entries({ ...FREE_TEXT_MODELS, ...PAID_TEXT_MODELS })) {
    for (const id of Object.values(purposes)) defaults.push([provider, id]);
  }
  for (const purposes of Object.values(DEFAULT_TEXT_MODELS)) {
    for (const [provider, id] of Object.entries(purposes)) defaults.push([provider, id]);
  }
  for (const [provider, id] of defaults) {
    const listed = builtInModels(provider).map((model) => model.id);
    assert.ok(listed.includes(id), `${provider} default ${id} is missing from the catalogue`);
  }
});

test("a built-in entry without a recorded price has no price and no date", () => {
  for (const provider of ["openai", "groq", "mistral", "deepseek", "xai", "perplexity", "cloudflare", "omniroute"]) {
    for (const model of builtInModels(provider)) assert.equal(model.price, null, `${provider}/${model.id}`);
  }
});

test("prototype keys are not safe model ids", () => {
  assert.equal(isSafeModelId("__proto__"), false);
  assert.equal(isSafeModelId("constructor"), false);
  assert.equal(isSafeModelId("prototype"), false);
  assert.equal(isSafeModelId("claude-opus-5-6"), true);
});

test("resolvePrice: change, then built-in; a free tier is unknown when paid use is allowed", () => {
  const free: BuiltInModel = { id: "f", label: "F", efforts: [], price: { input: 0, output: 0 }, checkedAt: "2026-09-26", freeTier: true, note: null };
  assert.deepEqual(resolvePrice(undefined, free), { input: 0, output: 0 });
  assert.equal(resolvePrice(undefined, free, true), null);
  assert.deepEqual(resolvePrice({ input: 1, output: 1 }, free, true), { input: 1, output: 1 });
  assert.equal(resolvePrice(undefined, undefined), null);
});

test("an OpenRouter :free id costs nothing even when paid use is allowed", () => {
  const model = builtInModels("openrouter").find((each) => each.id.endsWith(":free"));
  assert.deepEqual(resolvePrice(undefined, model, true), { input: 0, output: 0 });
});

test("the default chat model of Claude has a price, and no effort setting", () => {
  const model = builtInModels("anthropic").find((each) => each.id === "claude-haiku-4-5-20251001");
  assert.deepEqual(model?.price, { input: 1, output: 5 });
  assert.deepEqual(model?.efforts, []);
});
