import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveChain, type ChainCandidate } from "./config";
import type { UsageInput, UsageRow } from "./limits";

// The resolver with usage: a reached or unknown limit skips the entry with reason limit_reached.

const NOW = new Date("2026-12-22T10:00:00Z");
const candidates: ChainCandidate[] = [
  { id: "gemini", paid: false, missing: [], name: "gemini", model: "g-model" },
  { id: "anthropic", paid: true, missing: [], name: "anthropic", model: "claude-opus-5-6" },
  { id: "groq", paid: false, missing: [], name: "groq", model: "q-model" },
];
const row = (over: Partial<UsageRow>): UsageRow => ({ day: "2026-12-22", providerId: "gemini", model: "g-model", requests: 0, inputTokens: 0, outputTokens: 0, costMicros: 0, unpriced: 0, ...over });
const rows = (...list: UsageRow[]): UsageInput => ({ kind: "rows", now: NOW, rows: list });

test("a provider at its daily request limit is skipped with limit_reached and a sentence naming the limit and reset", () => {
  const config = { limits: { providers: { gemini: { daily: { requests: 2 } } } } };
  const { entries, skipped } = resolveChain({ candidates, config, paidAllowed: true, usage: rows(row({ requests: 2 })) });
  assert.equal(entries.some((e) => e.group === "gemini"), false);
  assert.deepEqual(skipped[0], {
    provider: "gemini",
    model: "g-model",
    reason: "limit_reached",
    detail: "Daily requests limit for gemini reached (2 requests used of 2 requests). Resets 2026-12-23 00:00 UTC.",
  });
});

test("a model at its own limit is skipped, and the provider's other model entries are not", () => {
  const config = { limits: { models: { anthropic: { "claude-opus-5-6": { monthly: { tokens: 10 } } } } } };
  const usage = rows(row({ providerId: "anthropic", model: "claude-opus-5-6", day: "2026-12-03", inputTokens: 6, outputTokens: 4 }));
  const { entries, skipped } = resolveChain({ candidates, config, paidAllowed: true, usage });
  assert.equal(entries.some((e) => e.group === "anthropic"), false);
  assert.equal(skipped.find((s) => s.provider === "anthropic")?.reason, "limit_reached");
  assert.equal(entries.some((e) => e.group === "gemini"), true);
});

test("usage unreadable: a paid provider with a limit is skipped; a free one with a limit continues", () => {
  const config = { limits: { providers: { gemini: { daily: { requests: 1 } }, anthropic: { daily: { requests: 1 } } } } };
  const { entries, skipped } = resolveChain({ candidates, config, paidAllowed: true, usage: { kind: "unreadable" } });
  assert.deepEqual(entries.map((e) => e.group), ["gemini", "groq"]);
  assert.deepEqual(skipped.find((s) => s.provider === "anthropic"), {
    provider: "anthropic",
    model: "claude-opus-5-6",
    reason: "limit_reached",
    detail: "This paid provider has a limit that cannot be checked now: its usage or a price is not available.",
  });
});

test("an unpriced attempt makes a cost limit unknown: a paid provider is skipped, a free one continues", () => {
  // The recorder stored these attempts as unpriced (no known price when they ran), so their cost is unknown.
  const config = { limits: { providers: { anthropic: { daily: { cost: 5 } }, gemini: { daily: { cost: 5 } } } } };
  const usage = rows(row({ providerId: "anthropic", model: "mystery", inputTokens: 3, unpriced: 1 }), row({ providerId: "gemini", model: "mystery", inputTokens: 3, unpriced: 1 }));
  const { entries, skipped } = resolveChain({ candidates, config, paidAllowed: true, usage });
  assert.equal(skipped.find((s) => s.provider === "anthropic")?.reason, "limit_reached");
  assert.equal(entries.some((e) => e.group === "gemini"), true);
});

test("no usage passed (no limit set): limits are not evaluated at all", () => {
  const config = { limits: { providers: { gemini: { daily: { requests: 1 } } } } };
  const { entries } = resolveChain({ candidates, config, paidAllowed: true });
  assert.equal(entries.some((e) => e.group === "gemini"), true);
});

test("a limit below the usage on the earlier days of the month does not block a daily limit", () => {
  const config = { limits: { providers: { gemini: { daily: { requests: 3 } } } } };
  const { entries } = resolveChain({ candidates, config, paidAllowed: true, usage: rows(row({ day: "2026-12-21", requests: 9 })) });
  assert.equal(entries.some((e) => e.group === "gemini"), true);
});
