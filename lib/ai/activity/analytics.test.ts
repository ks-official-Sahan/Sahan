import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import type { AiUsageDayRow } from "@/lib/data/ai-activity";

import { analyticsDays, averageOf, dailyTotals, limitMeters, loadActivityAnalytics, summarize, meterText } from "./analytics";
import { formatMicros } from "./model";

const row = (over: Partial<AiUsageDayRow>): AiUsageDayRow => ({
  day: "2026-12-22", providerId: "anthropic", model: "claude-opus-5-6", purpose: "chat", requests: 0, failures: 0, inputTokens: 0, outputTokens: 0, costMicros: 0, unpriced: 0, ms: 0, ...over,
});

describe("analyticsDays", () => {
  test("lists the UTC days of the period, oldest first, ending today", () => {
    assert.deepEqual(analyticsDays(new Date("2026-12-22T10:00:00Z"), 3), ["2026-12-20", "2026-12-21", "2026-12-22"]);
  });

  test("crosses a month and a year edge with no gap or repeat", () => {
    const days = analyticsDays(new Date("2027-01-02T23:59:00Z"), 7);
    assert.deepEqual(days, ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  test("a 90 day period over a leap February is exactly 90 distinct days", () => {
    const days = analyticsDays(new Date("2028-03-01T00:00:00Z"), 90);
    assert.equal(new Set(days).size, 90);
    assert.equal(days[0], "2027-12-03");
    assert.equal(days.at(-1), "2028-03-01");
  });
});

describe("summarize", () => {
  const days = analyticsDays(new Date("2026-12-22T10:00:00Z"), 7);

  test("averages divide by the right count: tokens and time by requests, cost by priced requests only", () => {
    const rows = [
      row({ requests: 2, failures: 1, inputTokens: 300, outputTokens: 100, costMicros: 800, unpriced: 0, ms: 500 }),
      row({ purpose: "blog", requests: 2, inputTokens: 100, outputTokens: 0, costMicros: 0, unpriced: 1, ms: 300 }),
    ];
    const [group] = summarize(rows, days, "provider");
    assert.equal(group!.requests, 4);
    assert.equal(group!.failures, 1);
    assert.equal(group!.avgTokens, 125); // 500 tokens over 4 requests
    assert.equal(group!.avgMs, 200); // 800 ms over 4 requests
    assert.equal(group!.pricedRequests, 3);
    assert.equal(group!.unpriced, 1);
    assert.equal(group!.avgCostMicros, 800 / 3); // priced requests only
  });

  test("a group with no requests shows null averages, never a division by zero", () => {
    const [group] = summarize([row({ requests: 0 })], days, "provider");
    assert.equal(group!.avgTokens, null);
    assert.equal(group!.avgMs, null);
    assert.equal(group!.avgCostMicros, null);
  });

  test("all requests unpriced: the average cost is null, and the unknown count is shown", () => {
    const [group] = summarize([row({ requests: 3, unpriced: 3, inputTokens: 9 })], days, "model");
    assert.equal(group!.avgCostMicros, null);
    assert.equal(group!.unpriced, 3);
  });

  test("groups by provider, model or purpose, largest first", () => {
    const rows = [row({ requests: 1 }), row({ providerId: "gemini", model: "g", purpose: "seo", requests: 5 })];
    assert.deepEqual(summarize(rows, days, "provider").map((g) => g.key), ["gemini", "anthropic"]);
    assert.deepEqual(summarize(rows, days, "model").map((g) => g.key), ["gemini / g", "anthropic / claude-opus-5-6"]);
    assert.deepEqual(summarize(rows, days, "purpose").map((g) => g.key), ["seo", "chat"]);
  });

  test("daily and monthly averages use the whole period, including days with no use", () => {
    // 7 days: 14 requests is 2 a day, so 60 in 30 days.
    const [group] = summarize([row({ requests: 14, costMicros: 70, inputTokens: 1 })], days, "provider");
    assert.equal(group!.perDay.requests, 2);
    assert.equal(group!.perMonth.requests, 60);
    assert.equal(group!.perDay.costMicros, 10);
  });

  test("a period that crosses a month edge has the same 30-day average", () => {
    const span = analyticsDays(new Date("2027-01-03T00:00:00Z"), 7);
    const [group] = summarize([row({ day: "2027-01-01", requests: 7 })], span, "provider");
    assert.equal(group!.perMonth.requests, 30);
  });

  test("no rows: no groups", () => {
    assert.deepEqual(summarize([], days, "provider"), []);
  });

  test("rows outside the period are ignored", () => {
    assert.deepEqual(summarize([row({ day: "2026-01-01", requests: 9 })], days, "provider"), []);
  });
});

describe("dailyTotals", () => {
  test("every day of the period appears, zero where nothing was used", () => {
    const days = analyticsDays(new Date("2026-12-22T10:00:00Z"), 3);
    const totals = dailyTotals([row({ day: "2026-12-21", requests: 4, costMicros: 40, unpriced: 1 })], days);
    assert.deepEqual(totals, [
      { day: "2026-12-20", requests: 0, costMicros: 0, unpriced: 0 },
      { day: "2026-12-21", requests: 4, costMicros: 40, unpriced: 1 },
      { day: "2026-12-22", requests: 0, costMicros: 0, unpriced: 0 },
    ]);
  });

  test("empty data: every day is zero", () => {
    const days = analyticsDays(new Date("2026-12-22T10:00:00Z"), 2);
    assert.deepEqual(dailyTotals([], days).map((d) => d.requests), [0, 0]);
  });
});

test("averageOf is null for a zero count and the quotient otherwise", () => {
  assert.equal(averageOf(10, 0), null);
  assert.equal(averageOf(10, 4), 2.5);
});

describe("limitMeters", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const usage = { kind: "rows" as const, now, rows: [row({ requests: 8, inputTokens: 40, costMicros: 2_000_000 })] };

  test("lists every set limit with used, limit and percent, and names the state in words", () => {
    const meters = limitMeters({ providers: { anthropic: { daily: { requests: 10 }, monthly: { cost: 4_000_000 } } } }, usage);
    const daily = meters.find((m) => m.period === "daily")!;
    assert.equal(daily.used, 8);
    assert.equal(daily.percent, 80);
    assert.equal(daily.state, "near");
    assert.equal(meterText(daily), "8 of 10 requests (80%). 80% or more of the limit.");
    const monthly = meters.find((m) => m.period === "monthly")!;
    assert.equal(monthly.used, 2_000_000);
    assert.equal(monthly.percent, 50);
    assert.equal(monthly.state, "ok");
  });

  test("a reached limit is stated as reached", () => {
    const [meter] = limitMeters({ providers: { anthropic: { daily: { requests: 8 } } } }, usage);
    assert.equal(meter!.state, "reached");
    assert.match(meterText(meter!), /Reached/);
  });

  test("an unknown cost is unknown, never a percentage", () => {
    const unknown = { kind: "rows" as const, now, rows: [row({ unpriced: 1 })] };
    const [meter] = limitMeters({ providers: { anthropic: { daily: { cost: 1 } } } }, unknown);
    assert.equal(meter!.used, null);
    assert.equal(meter!.state, "unknown");
    assert.equal(meter!.percent, null);
  });

  test("unreadable usage: every limit is unknown", () => {
    const meters = limitMeters({ providers: { anthropic: { daily: { requests: 1 } } } }, { kind: "unreadable" });
    assert.deepEqual(meters.map((m) => m.state), ["unknown"]);
  });

  test("a model limit is matched to its own model's rows only", () => {
    const limits = { models: { anthropic: { "claude-opus-5-6": { daily: { requests: 100 } } } } };
    const [meter] = limitMeters(limits, usage);
    assert.equal(meter!.used, 8);
    const other = limitMeters({ models: { anthropic: { "claude-haiku-5-5": { daily: { requests: 100 } } } } }, usage);
    assert.equal(other[0]!.used, 0);
  });

  test("no limit set: no meters", () => {
    assert.deepEqual(limitMeters(undefined, usage), []);
  });
});

test("formatMicros shows dollars with four decimals, prefixed as estimated by the caller", () => {
  assert.equal(formatMicros(1_500_000), "$1.5000");
  assert.equal(formatMicros(1_284_000_000), "$1,284.0000");
});

describe("loadActivityAnalytics", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const limited = { providers: { anthropic: { daily: { requests: 5 } } } };

  test("one grouped read for the period, and no limits read when no limit is set", async () => {
    let reads: Array<[string, string]> = [];
    const read = async (from: string, to: string) => (reads.push([from, to]), [row({ requests: 1 })]);
    const loaded = await loadActivityAnalytics({ kind: "saved", limits: undefined }, 7, { read, now });
    assert.deepEqual(reads, [["2026-12-16", "2026-12-22"]]);
    assert.equal(loaded.rows.length, 1);
    assert.equal(loaded.meters.length, 0);
  });

  test("with a limit set, exactly two reads in all: the period and the month", async () => {
    let calls = 0;
    const read = async () => (calls += 1, [row({ requests: 4 })]);
    const loaded = await loadActivityAnalytics({ kind: "saved", limits: limited }, 90, { read, now });
    assert.equal(calls, 2);
    assert.equal(loaded.meters[0]!.used, 4);
    assert.equal(loaded.meters[0]!.state, "near");
  });

  test("an unreadable configuration reads the period only and shows no limits", async () => {
    let calls = 0;
    const read = async () => (calls += 1, []);
    const loaded = await loadActivityAnalytics({ kind: "unreadable" }, 30, { read, now });
    assert.equal(calls, 1);
    assert.deepEqual(loaded.meters, []);
  });
});
