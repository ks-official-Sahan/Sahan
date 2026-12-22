import { strict as assert } from "node:assert";
import { describe, test } from "node:test";

import type { AiAttempt } from "@sahan-sac/ai-core/providers";

import { activityHref, costLabel, parseActivityQuery, planRun } from "./model";

const NOW = new Date("2026-12-22T23:30:00.000Z");

describe("planRun", () => {
  test("one row per attempt: answered, failed and cancelled, grouped into one UTC day's totals", () => {
    const attempts: AiAttempt[] = [
      { provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: false, errorClass: "http_429", ms: 120.4, model: "claude-opus-5-6", effort: "medium" },
      { provider: "anthropic/claude-opus-5-6", group: "anthropic", ok: true, ms: 800, model: "claude-opus-5-6", effort: "medium", usage: { inputTokens: 30, outputTokens: 70 } },
    ];
    const cancelled: AiAttempt[] = [{ provider: "gemini/2.5", group: "gemini", ok: false, errorClass: "cancelled", ms: 40, model: "2.5" }];
    const plan = planRun({ purpose: "blog", promptChars: 400, attempts, cancelled }, "req-1", NOW);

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
        ["2026-12-22", "anthropic", "claude-opus-5-6", "blog", 2, 1, 30, 70, 2],
        ["2026-12-22", "gemini", "2.5", "blog", 1, 0, 100, 0, 1],
      ]
    );
  });

  test("an attempt that asked for no model keeps null in the row and an empty string in the totals", () => {
    const plan = planRun({ purpose: "image", promptChars: 10, attempts: [{ provider: "nvidia", ok: true, ms: 5 }] }, "r", NOW);
    assert.equal(plan.requests[0]!.model, null);
    assert.equal(plan.totals[0]!.model, "");
  });

  test("the day is UTC, so the same instant falls on the same day whatever the server's zone", () => {
    const late = new Date("2026-12-22T23:59:59.000Z");
    assert.equal(planRun({ purpose: "chat", promptChars: 0, attempts: [{ provider: "p", ok: true, ms: 1 }] }, "r", late).totals[0]!.day, "2026-12-22");
  });

  test("no attempts, no rows", () => {
    const plan = planRun({ purpose: "chat", promptChars: 0, attempts: [] }, "r", NOW);
    assert.deepEqual(plan, { requests: [], totals: [] });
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
    assert.deepEqual(query, { filter: {} });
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
