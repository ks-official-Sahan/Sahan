import assert from "node:assert/strict";
import { test } from "node:test";

import { ceilingUse, checkStrictSave, effectiveStrict, neuronsFor, strictWindows, VOYAGE_FREE_TOKENS, VOYAGE_DEFAULT_TOTAL_TOKENS } from "./strict-limits";

const NOW = new Date("2026-12-31T23:59:30.000Z");

test("Voyage has no saved limit: its total is 90% of the 200 million free tokens", () => {
  assert.equal(VOYAGE_FREE_TOKENS, 200_000_000);
  assert.equal(VOYAGE_DEFAULT_TOTAL_TOKENS, 180_000_000);
  assert.deepEqual(effectiveStrict(undefined, "voyage"), { total: { tokens: 180_000_000 } });
  assert.deepEqual(effectiveStrict({ minute: { requests: 5 } }, "voyage"), { minute: { requests: 5 }, total: { tokens: 180_000_000 } });
});

test("a saved Voyage total replaces the default; other providers have no default", () => {
  assert.deepEqual(effectiveStrict({ total: { tokens: 150_000_000 } }, "voyage"), { total: { tokens: 150_000_000 } });
  assert.equal(effectiveStrict(undefined, "gemini"), null);
  assert.equal(effectiveStrict({}, "gemini"), null);
});

test("windows are UTC, start from one clock, and only windows with a limit appear", () => {
  const windows = strictWindows({ minute: { requests: 5 }, day: { tokens: 100 }, month: { requests: 9, tokens: 900 }, total: { tokens: 1000 }, usedElsewhere: 40 }, NOW);
  assert.deepEqual(windows, [
    { kind: "minute", start: "2026-12-31T23:59:00.000Z", requests: 5, tokens: null, offset: 0 },
    { kind: "day", start: "2026-12-31T00:00:00.000Z", requests: null, tokens: 100, offset: 0 },
    { kind: "month", start: "2026-12-01T00:00:00.000Z", requests: 9, tokens: 900, offset: 0 },
    { kind: "total", start: "1970-01-01T00:00:00.000Z", requests: null, tokens: 1000, offset: 40 },
  ]);
});

test("used elsewhere counts towards the total only, and only for tokens", () => {
  const windows = strictWindows({ minute: { tokens: 10 }, total: { requests: 3 }, usedElsewhere: 7 }, NOW);
  assert.equal(windows.find((w) => w.kind === "minute")?.offset, 0);
  assert.deepEqual(windows.find((w) => w.kind === "total"), { kind: "total", start: "1970-01-01T00:00:00.000Z", requests: 3, tokens: null, offset: 0 });
});

test("largest possible use: UTF-8 bytes of everything sent, a per-message allowance, and the output cap", () => {
  const prompt = { system: "é", user: "a" }; // "é" is 2 bytes in UTF-8
  const use = ceilingUse({ prompt, maxTokens: 500 });
  assert.deepEqual(use, { requests: 1, tokens: 2 + 1 + 2 * 64 + 500, input: 2 + 1 + 2 * 64, output: 500 });
});

test("a JSON schema sent with the call counts towards the input bound", () => {
  const plain = ceilingUse({ prompt: { system: "s", user: "u" }, maxTokens: 10 })!;
  const withSchema = ceilingUse({ prompt: { system: "s", user: "u" }, jsonSchema: { type: "object", properties: { a: { type: "string" } } }, maxTokens: 10 })!;
  assert.ok(withSchema.tokens > plain.tokens + 30);
});

test("no output cap means no bound: the call is refused unless the reservation has one", () => {
  assert.equal(ceilingUse({ prompt: { system: "s", user: "u" } }), null);
});

test("effort adds the Claude headroom the request really sends", () => {
  const base = ceilingUse({ prompt: { system: "s", user: "u" }, maxTokens: 100 })!;
  const high = ceilingUse({ prompt: { system: "s", user: "u" }, maxTokens: 100, effort: "high" })!;
  assert.equal(high.tokens - base.tokens, 12000);
});

test("saving: Voyage's total cannot be removed or raised above the free allowance", () => {
  assert.equal(checkStrictSave("voyage", { minute: { requests: 1 } }), "total_required");
  assert.equal(checkStrictSave("voyage", { total: { requests: 5 } }), "total_required");
  assert.equal(checkStrictSave("voyage", { total: { tokens: VOYAGE_FREE_TOKENS + 1 } }), "above_allowance");
  assert.equal(checkStrictSave("voyage", { total: { tokens: VOYAGE_FREE_TOKENS } }), null);
  assert.equal(checkStrictSave("voyage", { total: { tokens: 1000 }, usedElsewhere: 0 }), null);
  assert.equal(checkStrictSave("gemini", { minute: { requests: 1 } }), null);
});

test("Cloudflare stops at 9,500 neurons a day with nothing saved; a saved value replaces it", () => {
  assert.deepEqual(effectiveStrict(undefined, "cloudflare"), { dailyNeurons: 9_500 });
  assert.deepEqual(effectiveStrict({ day: { requests: 3 } }, "cloudflare"), { day: { requests: 3 }, dailyNeurons: 9_500 });
  assert.deepEqual(effectiveStrict({ dailyNeurons: 4_000 }, "cloudflare"), { dailyNeurons: 4_000 });
  assert.deepEqual(strictWindows({ dailyNeurons: 9_500 }, NOW), [{ kind: "day", start: "2026-12-31T00:00:00.000Z", requests: null, tokens: 9_500, offset: 0, unit: "neurons" }]);
});

test("neurons: input and output at the model's own rates, rounded up; an unknown model at the highest", () => {
  assert.equal(neuronsFor("@cf/openai/gpt-oss-120b", { input: 1_000_000, output: 1_000_000 }), 31_818 + 68_182);
  assert.equal(neuronsFor("@cf/openai/gpt-oss-20b", { input: 1, output: 0 }), 1);
  assert.equal(neuronsFor("@cf/some/new-model", { input: 1_000_000, output: 1_000_000 }), 60_000 + 443_756);
  assert.equal(neuronsFor(undefined, { input: 0, output: 1_000_000 }), 443_756);
  assert.equal(neuronsFor("constructor", { input: 0, output: 1_000_000 }), 443_756);
});

test("saving: Cloudflare's daily neurons stay within the free allowance and may be left out", () => {
  assert.equal(checkStrictSave("cloudflare", { dailyNeurons: 10_001 }), "above_allowance");
  assert.equal(checkStrictSave("cloudflare", { dailyNeurons: 10_000 }), null);
  assert.equal(checkStrictSave("cloudflare", undefined), null);
});
