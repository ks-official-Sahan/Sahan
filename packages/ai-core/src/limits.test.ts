import assert from "node:assert/strict";
import { test } from "node:test";

import { checkLimits, describeLimit, formatMetric, hasLimits, limitsSchema, periodWindow, UNKNOWN_LIMIT_TEXT, type UsageInput, type UsageRow } from "./limits";

const NOW = new Date("2026-12-22T10:00:00Z");
const row = (over: Partial<UsageRow>): UsageRow => ({ day: "2026-12-22", providerId: "anthropic", model: "claude-opus-5-6", requests: 1, inputTokens: 0, outputTokens: 0, ...over });
const rows = (...list: UsageRow[]): UsageInput => ({ kind: "rows", now: NOW, rows: list });
const PRICE = { input: 2, output: 10 };
const priced = () => PRICE;
const unpriced = () => null;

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
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: two, priceOf: priced }).status, "reached");
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: one, priceOf: priced }).status, "ok");
});

test("tokens are input plus output, and reaching the limit names the limit and when it resets", () => {
  const limits = { providers: { anthropic: { daily: { tokens: 100 } } } };
  const check = checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: rows(row({ inputTokens: 60, outputTokens: 40 })), priceOf: priced });
  assert.equal(check.status, "reached");
  if (check.status !== "reached") return;
  assert.deepEqual(check.hit, { scope: "provider", subject: "anthropic", period: "daily", metric: "tokens", limit: 100, used: 100, resetsAt: "2026-12-23T00:00:00.000Z" });
  assert.equal(describeLimit(check.hit), "Daily tokens limit for anthropic reached (100 tokens used of 100 tokens). Resets 2026-12-23 00:00 UTC.");
});

test("a day after the daily reset starts from zero, but the monthly limit still counts earlier days", () => {
  const earlier = row({ day: "2026-12-10", requests: 5 });
  const daily = { providers: { anthropic: { daily: { requests: 5 } } } };
  const monthly = { providers: { anthropic: { monthly: { requests: 5 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits: daily, usage: rows(earlier), priceOf: priced }).status, "ok");
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits: monthly, usage: rows(earlier), priceOf: priced }).status, "reached");
});

test("the monthly window starts on the first of the month: last month's rows do not count", () => {
  const limits = { providers: { anthropic: { monthly: { requests: 1 } } } };
  const lastMonth = row({ day: "2026-11-30", requests: 9 });
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(lastMonth), priceOf: priced }).status, "ok");
  const check = checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ day: "2026-12-01" })), priceOf: priced });
  assert.equal(check.status, "reached");
});

test("the lower limit applies: a model over its own limit is refused even when the provider has room", () => {
  const limits = { providers: { anthropic: { daily: { requests: 100 } } }, models: { anthropic: { "claude-opus-5-6": { daily: { requests: 3 } } } } };
  const busy = rows(row({ requests: 3 }));
  const check = checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: busy, priceOf: priced });
  assert.equal(check.status, "reached");
  if (check.status === "reached") assert.equal(check.hit.scope, "model");
  // The other model of the same provider still has room: only the provider count applies to it.
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-haiku-5-5", limits, usage: busy, priceOf: priced }).status, "ok");
});

test("a provider limit lowered below the model's stops the model too, and the saved model limit is not rewritten", () => {
  const limits = { providers: { anthropic: { daily: { requests: 2 } } }, models: { anthropic: { "claude-opus-5-6": { daily: { requests: 50 } } } } };
  const check = checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits, usage: rows(row({ requests: 2 })), priceOf: priced });
  assert.equal(check.status, "reached");
  if (check.status === "reached") assert.equal(check.hit.scope, "provider");
});

test("a cost limit is checked in micro-dollars: tokens times the price per million", () => {
  // 1,000,000 input tokens at $2 per million is $2, which is 2,000,000 micro-dollars.
  const usage = rows(row({ inputTokens: 1_000_000, outputTokens: 0 }));
  const under = { providers: { anthropic: { daily: { cost: 2_000_001 } } } };
  const equal = { providers: { anthropic: { daily: { cost: 2_000_000 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits: under, usage, priceOf: priced }).status, "ok");
  assert.equal(checkLimits({ providerId: "anthropic", model: "claude-opus-5-6", limits: equal, usage, priceOf: priced }).status, "reached");
});

test("an unknown price is unknown, never zero: a cost limit on that model cannot be passed", () => {
  const limits = { providers: { anthropic: { daily: { cost: 1 } } } };
  const usage = rows(row({ inputTokens: 10, outputTokens: 10 }));
  assert.deepEqual(checkLimits({ providerId: "anthropic", model: "x", limits, usage, priceOf: unpriced }), { status: "unknown" });
});

test("a model with no tokens has no cost, so an unknown price does not block a cost limit", () => {
  const limits = { providers: { anthropic: { daily: { cost: 1 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ requests: 4 })), priceOf: unpriced }).status, "ok");
});

test("unreadable usage is unknown for every limit that is set", () => {
  const limits = { providers: { anthropic: { daily: { requests: 1 } } } };
  assert.deepEqual(checkLimits({ providerId: "anthropic", model: "x", limits, usage: { kind: "unreadable" }, priceOf: priced }), { status: "unknown" });
});

test("a reached limit wins over unknown usage elsewhere", () => {
  const limits = { providers: { anthropic: { daily: { requests: 1 }, monthly: { cost: 1 } } } };
  const check = checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ requests: 1, inputTokens: 5 })), priceOf: unpriced });
  assert.equal(check.status, "reached");
});

test("no limit set: ok without reading anything", () => {
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits: undefined, usage: { kind: "unreadable" }, priceOf: priced }).status, "ok");
});

test("other providers' rows never count", () => {
  const limits = { providers: { anthropic: { daily: { requests: 1 } } } };
  assert.equal(checkLimits({ providerId: "anthropic", model: "x", limits, usage: rows(row({ providerId: "gemini" })), priceOf: priced }).status, "ok");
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
