import assert from "node:assert/strict";
import { test } from "node:test";

import { checkLimits, describeLimit, formatMetric, hasLimits, limitsSchema, nearLimit, periodWindow, UNKNOWN_LIMIT_TEXT, usedSoFar, type LimitsConfig, type UsageInput, type UsageRow } from "./limits";

const NOW = new Date("2026-12-22T10:00:00Z");
// costMicros and unpriced are what the recorder stored when each attempt ran (ticket #143).
const row = (over: Partial<UsageRow>): UsageRow => ({
  day: "2026-12-22", providerId: "anthropic", model: "claude-opus-5-6", requests: 1, inputTokens: 0, outputTokens: 0, costMicros: 0, unpriced: 0, ...over,
});
const rows = (...list: UsageRow[]): UsageInput => ({ kind: "rows", now: NOW, rows: list });

test("periods are UTC days and calendar months, with the reset time after each", () => {
  assert.deepEqual(periodWindow(NOW), { today: "2026-12-22", monthStart: "2026-12-01", resetsDaily: "2026-12-23T00:00:00.000Z", resetsMonthly: "2027-01-01T00:00:00.000Z" });
  // 23:59 UTC is still today, and the day after is the first of the month.
  assert.equal(periodWindow(new Date("2026-12-31T23:59:59Z")).today, "2026-12-31");
  assert.equal(periodWindow(new Date("2026-12-31T23:59:59Z")).resetsDaily, "2027-01-01T00:00:00.000Z");
});

test("a request count equal to the limit is reached; one below is not", () => {
  const limits = { providers: { anthropic: { daily: { requests: 2 } } } };
  const two = rows(row({ requests: 1 }), row({ requests: 1 }));
  const one = rows(row({ requests: 1 }));
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: two }).status, "reached");
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: one }).status, "ok");
});

test("tokens are input plus output, and reaching the limit names the limit and when it resets", () => {
  const limits = { providers: { anthropic: { daily: { tokens: 100 } } } };
  const check = checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: rows(row({ inputTokens: 60, outputTokens: 40 })) });
  assert.equal(check.status, "reached");
  if (check.status !== "reached") return;
  assert.deepEqual(check.hit, { scope: "provider", subject: "anthropic", period: "daily", metric: "tokens", limit: 100, used: 100, resetsAt: "2026-12-23T00:00:00.000Z" });
  assert.equal(describeLimit(check.hit), "Daily tokens limit for anthropic reached (100 tokens used of 100 tokens). Resets 2026-12-23 00:00 UTC.");
});

test("a day after the daily reset starts from zero, but the monthly limit still counts earlier days", () => {
  const earlier = row({ day: "2026-12-10", requests: 5 });
  const daily = { providers: { anthropic: { daily: { requests: 5 } } } };
  const monthly = { providers: { anthropic: { monthly: { requests: 5 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits: daily, usage: rows(earlier) }).status, "ok");
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits: monthly, usage: rows(earlier) }).status, "reached");
});

test("the monthly window starts on the first of the month: last month's rows do not count", () => {
  const limits = { providers: { anthropic: { monthly: { requests: 1 } } } };
  const lastMonth = row({ day: "2026-11-30", requests: 9 });
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(lastMonth) }).status, "ok");
  const check = checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ day: "2026-12-01" })) });
  assert.equal(check.status, "reached");
});

test("the lower limit applies: a model over its own limit is refused even when the provider has room", () => {
  const limits = { providers: { anthropic: { daily: { requests: 100 } } }, models: { anthropic: { "claude-opus-5-6": { daily: { requests: 3 } } } } };
  const busy = rows(row({ requests: 3 }));
  const check = checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: busy });
  assert.equal(check.status, "reached");
  if (check.status === "reached") assert.equal(check.hit.scope, "model");
  // The other model of the same provider still has room: only the provider count applies to it.
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-haiku-5-5", limits, usage: busy }).status, "ok");
});

test("a provider limit lowered below the model's stops the model too, and the saved model limit is not rewritten", () => {
  const limits = { providers: { anthropic: { daily: { requests: 2 } } }, models: { anthropic: { "claude-opus-5-6": { daily: { requests: 50 } } } } };
  const check = checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: rows(row({ requests: 2 })) });
  assert.equal(check.status, "reached");
  if (check.status === "reached") assert.equal(check.hit.scope, "provider");
});

test("a cost limit sums the cost stored when each attempt ran, in micro-dollars", () => {
  // Stored cost: $2.00 for the day's first call and $0.50 for the second: $2.50, 2,500,000 micro-dollars.
  const usage = rows(row({ costMicros: 2_000_000 }), row({ costMicros: 500_000 }));
  const under = { providers: { anthropic: { daily: { cost: 2_500_001 } } } };
  const equal = { providers: { anthropic: { daily: { cost: 2_500_000 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits: under, usage }).status, "ok");
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits: equal, usage }).status, "reached");
});

test("a stored cost stays as it was recorded: the limit does not depend on any price now", () => {
  // The rows carry the cost fixed at record time. Nothing here takes a price, so a later price change cannot move the total.
  const usage = rows(row({ inputTokens: 1_000_000, costMicros: 2_000_000 }));
  const limits = { providers: { anthropic: { daily: { cost: 2_000_000 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage }).status, "reached");
});

test("a row whose price was unknown makes a cost limit unknown in that period, never zero", () => {
  const limits = { providers: { anthropic: { daily: { cost: 1 } } } };
  const usage = rows(row({ inputTokens: 10, outputTokens: 10, costMicros: 0, unpriced: 1 }));
  assert.deepEqual(checkLimits({ providerId: "anthropic", model: "x", limits, usage }), { status: "unknown" });
});

test("an unpriced row outside the period does not make a cost limit unknown", () => {
  const limits = { providers: { anthropic: { monthly: { cost: 1 } } } };
  const lastMonth = row({ day: "2026-11-30", inputTokens: 10, costMicros: 0, unpriced: 1 });
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(lastMonth) }).status, "ok");
});

test("usedSoFar for cost is null while any in-period row is unpriced, and the sum otherwise", () => {
  const usage = rows(row({ costMicros: 300 }), row({ costMicros: 0, unpriced: 1, inputTokens: 4 }));
  const priced = rows(row({ costMicros: 300 }), row({ costMicros: 200 }));
  const match = () => true;
  if (usage.kind !== "rows" || priced.kind !== "rows") assert.fail("rows expected");
  assert.equal(usedSoFar({ usage, match, period: "monthly", metric: "cost" }), null);
  assert.equal(usedSoFar({ usage: priced, match, period: "monthly", metric: "cost" }), 500);
});

test("a zero-token attempt has no cost to pass, so a cost limit still has room", () => {
  const limits = { providers: { anthropic: { daily: { cost: 1 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ requests: 4 })) }).status, "ok");
});

test("unreadable usage is unknown for every limit that is set", () => {
  const limits = { providers: { anthropic: { daily: { requests: 1 } } } };
  assert.deepEqual(checkLimits({ providerId: "anthropic", model: "x", limits, usage: { kind: "unreadable" } }), { status: "unknown" });
});

test("a reached limit wins over unknown usage elsewhere", () => {
  const limits = { providers: { anthropic: { daily: { requests: 1 }, monthly: { cost: 1 } } } };
  const check = checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ requests: 1, inputTokens: 5, unpriced: 1 })) });
  assert.equal(check.status, "reached");
});

test("no limit set: ok without reading anything", () => {
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits: undefined, usage: { kind: "unreadable" } }).status, "ok");
});

test("other providers' rows never count", () => {
  const limits = { providers: { anthropic: { daily: { requests: 1 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ providerId: "gemini" })) }).status, "ok");
});

test("nearLimit is true from 80% of the limit, inclusive, and false below it", () => {
  assert.equal(nearLimit(79, 100), false);
  assert.equal(nearLimit(80, 100), true);
  assert.equal(nearLimit(100, 100), true);
  assert.equal(nearLimit(4, 5), true);
  assert.equal(nearLimit(3, 5), false);
});

test("hasLimits is true only when a limit has a value", () => {
  assert.equal(hasLimits(undefined), false);
  assert.equal(hasLimits({ providers: { anthropic: {} } }), false);
  assert.equal(hasLimits({ models: { anthropic: { x: { monthly: { tokens: 1 } } } } }), true);
});

test("the schema refuses zero, fractions and negative values", () => {
  assert.equal(limitsSchema.safeParse({ providers: { anthropic: { daily: { requests: 0 } } } }).success, false);
  assert.equal(limitsSchema.safeParse({ providers: { anthropic: { daily: { tokens: 1.5 } } } }).success, false);
  assert.equal(limitsSchema.safeParse({ providers: { anthropic: { monthly: { cost: -1 } } } }).success, false);
  assert.equal(limitsSchema.safeParse({ providers: { anthropic: { monthly: { cost: 1 } } }, futureKey: true }).success, true);
});

test("formats each metric for people", () => {
  assert.equal(formatMetric("requests", 3), "3 requests");
  assert.equal(formatMetric("tokens", 1200), "1200 tokens");
  assert.equal(formatMetric("cost", 2_500_000), "$2.5000");
  assert.match(UNKNOWN_LIMIT_TEXT, /cannot be checked/);
});

const day = (providerId: string, model: string, requests: number, tokens = 0): UsageRow => ({ day: "2026-12-26", providerId, model, requests, inputTokens: tokens, outputTokens: 0, costMicros: 0, unpriced: 0 });
const today = (...rows: UsageRow[]): UsageInput => ({ kind: "rows", now: new Date("2026-12-26T10:00:00Z"), rows });

test("Groq's default: each model on its own, with nothing saved", () => {
  const check = (usage: UsageInput, limits?: LimitsConfig) => checkLimits({ providerId: "groq", model: "openai/gpt-oss-20b", limits, usage });
  assert.equal(check(today(day("groq", "openai/gpt-oss-20b", 94), day("groq", "openai/gpt-oss-120b", 500))).status, "ok");
  const hit = check(today(day("groq", "openai/gpt-oss-20b", 95)));
  assert.equal(hit.status === "reached" && describeLimit(hit.hit), "Daily requests limit for openai/gpt-oss-20b reached (95 requests used of 95 requests). Resets 2026-12-27 00:00 UTC.");
  assert.equal(check(today(day("groq", "openai/gpt-oss-20b", 1, 190_000))).status, "reached");
  // A saved daily limit replaces the default of that measure only, on the provider or on the model.
  const saved: LimitsConfig[] = [{ providers: { groq: { daily: { requests: 5000 } } } }, { models: { groq: { "openai/gpt-oss-20b": { daily: { requests: 5000 } } } } }];
  for (const limits of saved) {
    assert.equal(check(today(day("groq", "openai/gpt-oss-20b", 95)), limits).status, "ok");
    assert.equal(check(today(day("groq", "openai/gpt-oss-20b", 95, 190_000)), limits).status, "reached");
  }
  assert.equal(check(today(day("groq", "openai/gpt-oss-20b", 95)), { providers: { groq: { monthly: { requests: 5000 } } } }).status, "reached");
});

test("OpenRouter's default: its free models together, and never a paid one", () => {
  const usage = today(day("openrouter", "a:free", 40), day("openrouter", "b:free", 7), day("openrouter", "paid/model", 900));
  assert.equal(checkLimits({ providerId: "openrouter", model: "a:free", limits: undefined, usage }).status, "reached");
  assert.equal(checkLimits({ providerId: "openrouter", model: "paid/model", limits: undefined, usage }).status, "ok");
  assert.equal(checkLimits({ providerId: "openrouter-2", model: "a:free", limits: undefined, usage }).status, "ok");
  assert.equal(checkLimits({ providerId: "gemini", model: "g", limits: undefined, usage }).status, "ok");
});
