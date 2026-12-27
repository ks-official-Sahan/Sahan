import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import type { AiAttempt } from "@sahan-sac/ai-core/providers";

import { activityHref, costLabel, formatMs, parseActivityQuery, planRun, purposeLabel, type PriceFor } from "./model";

const NOW = new Date("2026-12-22T23:30:00.000Z");
const NO_PRICE: PriceFor = () => null;
const OPUS_PRICE = { input: 4, output: 20 };
const priced: PriceFor = (providerId, model) => (providerId === "anthropic" && model === "claude-opus-5-6" ? OPUS_PRICE : null);

describe("planRun", () => {
  test("one row per attempt: answered, failed and cancelled, grouped into one UTC day's totals", () => {
    const attempts: AiAttempt[] = [
      { provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: false, errorClass: "http_429", ms: 120.4, model: "claude-opus-5-6", effort: "medium" },
      { provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: true, ms: 800, model: "claude-opus-5-6", effort: "medium", usage: { inputTokens: 30, outputTokens: 70 } },
    ];
    const cancelled: AiAttempt[] = [{ provider: "gemini/2.5", group: "gemini", ok: false, errorClass: "cancelled", ms: 40, model: "2.5" }];
    const plan = planRun({ purpose: "blog", promptChars: 400, attempts, cancelled }, "req-1", NOW, NO_PRICE);

    assert.deepEqual(
      plan.requests.map((row) => [row.result, row.providerId, row.errorClass, row.ms, row.inputTokens, row.outputTokens, row.estimated, row.requestId]),
      [
        ["failed", "anthropic", "http_429", 120, null, null, false, "req-1"],
        ["ok", "anthropic", null, 800, 30, 70, false, "req-1"],
        ["cancelled", "gemini", null, 40, 100, null, true, "req-1"],
      ]
    );
    assert.deepEqual(
      plan.totals.map((t) => [t.day, t.providerId, t.model, t.purpose, t.requests, t.failures, t.inputTokens, t.outputTokens, t.unpriced]),
      [
        ["2026-12-22", "anthropic", "claude-opus-5-6", "blog", 2, 1, 30, 70, 1],
        ["2026-12-22", "gemini", "2.5", "blog", 1, 0, 100, 0, 1],
      ]
    );
  });

  test("an attempt that asked for no model keeps null in the row and an empty string in the totals", () => {
    const plan = planRun({ purpose: "image", promptChars: 10, attempts: [{ provider: "nvidia", ok: true, ms: 5 }] }, "r", NOW, NO_PRICE);
    assert.equal(plan.requests[0]!.model, null);
    assert.equal(plan.totals[0]!.model, "");
  });

  test("the day is UTC, so the same instant falls on the same day whatever the server's zone", () => {
    const late = new Date("2026-12-22T23:59:59.000Z");
    assert.equal(planRun({ purpose: "chat", promptChars: 0, attempts: [{ provider: "p", ok: true, ms: 1 }] }, "r", late, NO_PRICE).totals[0]!.day, "2026-12-22");
  });

  test("no attempts, no rows", () => {
    const plan = planRun({ purpose: "chat", promptChars: 0, attempts: [] }, "r", NOW, NO_PRICE);
    assert.deepEqual(plan, { requests: [], totals: [] });
  });
});

describe("planRun costs (fixed when the attempt runs)", () => {
  const answered = (usage: AiAttempt["usage"]): AiAttempt[] => [{ provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: true, ms: 10, model: "claude-opus-5-6", usage }];

  test("a known price prices the attempt: input and output tokens times the price, in micro-dollars", () => {
    // 1,000 in at $4/M is 4,000 micro-dollars; 500 out at $20/M is 10,000.
    const plan = planRun({ purpose: "chat", promptChars: 1, attempts: answered({ inputTokens: 1000, outputTokens: 500 }) }, "r", NOW, priced);
    assert.equal(plan.requests[0]!.costMicros, 14_000);
    assert.equal(plan.totals[0]!.costMicros, 14_000);
    assert.equal(plan.totals[0]!.unpriced, 0);
  });

  test("a free call with a known price of zero is priced, at zero", () => {
    const free: PriceFor = () => ({ input: 0, output: 0 });
    const plan = planRun({ purpose: "chat", promptChars: 1, attempts: answered({ inputTokens: 900, outputTokens: 100 }) }, "r", NOW, free);
    assert.equal(plan.requests[0]!.costMicros, 0);
    assert.equal(plan.totals[0]!.unpriced, 0);
  });

  test("an unknown price with tokens is unknown: null, counted as unpriced, never zero", () => {
    const plan = planRun({ purpose: "chat", promptChars: 1, attempts: answered({ inputTokens: 10, outputTokens: 10 }) }, "r", NOW, NO_PRICE);
    assert.equal(plan.requests[0]!.costMicros, null);
    assert.equal(plan.totals[0]!.costMicros, 0);
    assert.equal(plan.totals[0]!.unpriced, 1);
  });

  test("a failure with no tokens costs zero whatever its price, so it is not unpriced", () => {
    const failed: AiAttempt[] = [{ provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: false, errorClass: "http_500", ms: 5, model: "claude-opus-5-6" }];
    const plan = planRun({ purpose: "chat", promptChars: 1, attempts: failed }, "r", NOW, NO_PRICE);
    assert.equal(plan.requests[0]!.costMicros, 0);
    assert.equal(plan.totals[0]!.unpriced, 0);
  });

  test("a success that reported no tokens (an image) has an unknown cost, unless the model is free", () => {
    const image: AiAttempt[] = [{ provider: "gemini", group: "gemini", ok: true, ms: 5, model: "image-model" }];
    const paid = planRun({ purpose: "image", promptChars: 1, attempts: image }, "r", NOW, priced);
    assert.equal(paid.requests[0]!.costMicros, null);
    assert.equal(paid.totals[0]!.unpriced, 1);
    const free = planRun({ purpose: "image", promptChars: 1, attempts: image }, "r", NOW, () => ({ input: 0, output: 0 }));
    assert.equal(free.requests[0]!.costMicros, 0);
    assert.equal(free.totals[0]!.unpriced, 0);
  });

  test("an unreadable configuration makes every attempt unpriced, even one with no tokens", () => {
    const failed: AiAttempt[] = [{ provider: "anthropic", ok: false, ms: 5, model: "claude-opus-5-6" }];
    const plan = planRun({ purpose: "chat", promptChars: 1, attempts: [...answered({ inputTokens: 1, outputTokens: 1 }), ...failed] }, "r", NOW, null);
    assert.deepEqual(plan.requests.map((row) => row.costMicros), [null, null]);
    assert.equal(plan.totals[0]!.unpriced, 2);
  });

  test("a cancelled attempt is priced from its estimated input tokens", () => {
    const cancelled: AiAttempt[] = [{ provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: false, errorClass: "cancelled", ms: 3, model: "claude-opus-5-6" }];
    // 400 prompt characters are about 100 tokens; 100 at $4/M is 400 micro-dollars.
    const plan = planRun({ purpose: "chat", promptChars: 400, attempts: [], cancelled }, "r", NOW, priced);
    assert.equal(plan.requests[0]!.costMicros, 400);
    assert.equal(plan.requests[0]!.estimated, true);
  });

  test("the price is asked for each attempt's provider group and model, not the provider's display name", () => {
    const seen: Array<[string, string | null]> = [];
    const spy: PriceFor = (providerId, model) => (seen.push([providerId, model]), null);
    planRun({ purpose: "chat", promptChars: 1, attempts: answered({ inputTokens: 1, outputTokens: 0 }) }, "r", NOW, spy);
    assert.deepEqual(seen, [["anthropic", "claude-opus-5-6"]]);
  });

  test("totals add the costs of priced attempts and count the unpriced ones separately", () => {
    const attempts: AiAttempt[] = [
      { provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: true, ms: 1, model: "claude-opus-5-6", usage: { inputTokens: 250, outputTokens: 0 } },
      { provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: true, ms: 1, model: "claude-opus-5-6", usage: { inputTokens: 250, outputTokens: 0 } },
      { provider: "anthropic/claude-sonnet", group: "anthropic", ok: true, ms: 1, model: "claude-sonnet", usage: { inputTokens: 10, outputTokens: 0 } },
    ];
    const plan = planRun({ purpose: "chat", promptChars: 1, attempts }, "r", NOW, priced);
    const byModel = Object.fromEntries(plan.totals.map((t) => [t.model, t]));
    assert.equal(byModel["claude-opus-5-6"]!.costMicros, 2_000);
    assert.equal(byModel["claude-opus-5-6"]!.unpriced, 0);
    assert.equal(byModel["claude-sonnet"]!.costMicros, 0);
    assert.equal(byModel["claude-sonnet"]!.unpriced, 1);
    assert.equal(byModel["claude-sonnet"]!.requests, 1);
  });
});

describe("parseActivityQuery", () => {
  test("keeps valid filters and drops anything unknown before it reaches the database", () => {
    const query = parseActivityQuery({
      provider: "anthropic",
      model: "claude-haiku-5-5",
      purpose: "chat",
      result: "cancelled",
      before: "1766444400000_clx9abc12",
    });
    assert.deepEqual(query.filter, { providerId: "anthropic", model: "claude-haiku-5-5", purpose: "chat", result: "cancelled" });
    assert.equal(query.before?.id, "clx9abc12");
    assert.equal(query.before?.createdAt.getTime(), 1766444400000);
  });

  test("rejects values that do not match, and unknown purposes or results", () => {
    const query = parseActivityQuery({
      provider: "Anthropic; DROP",
      model: "x".repeat(121),
      purpose: "admin",
      result: "exploded",
      before: "not-a-cursor",
    });
    assert.deepEqual(query, { filter: {}, period: 30, view: "provider" });
  });

  test("a repeated parameter uses its first value", () => {
    assert.equal(parseActivityQuery({ purpose: ["seo", "chat"] }).filter.purpose, "seo");
  });
});

test("activityHref keeps the filters and adds the cursor", () => {
  assert.equal(activityHref({}), "/admin/ai/activity");
  assert.equal(activityHref({ providerId: "gemini", result: "failed" }, "1_x"), "/admin/ai/activity?provider=gemini&result=failed&before=1_x");
});

test("costLabel shows unknown for an unpriced attempt, never zero", () => {
  assert.equal(costLabel(null), "Unknown");
  assert.equal(costLabel(1_500), "~$0.0015");
});

test("durations and purposes read as people write them, and an unknown purpose stays as saved", () => {
  assert.deepEqual([999.4, 999.6, 1387, 20_000].map(formatMs), ["999 ms", "1.0 s", "1.4 s", "20.0 s"]);
  assert.equal(purposeLabel("blog-queue"), "Blog queue");
  assert.equal(purposeLabel("old-purpose"), "old-purpose");
});
