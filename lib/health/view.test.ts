import assert from "node:assert/strict";
import { test } from "node:test";

import { liveIncidents, scheduledText } from "./view";

const incidents = [
  { providerId: "groq", startedAt: new Date("2026-12-22T10:00:00Z"), lastError: "timeout" },
  { providerId: "openai", startedAt: new Date("2026-12-22T10:05:00Z"), lastError: "http_503" },
  { providerId: "removed-provider", startedAt: new Date("2026-12-22T10:06:00Z"), lastError: null },
];

test("the pages show only incidents of a configured, switched-on provider", () => {
  const env = { GROQ_API_KEY: "test-only-not-a-key" } as never;
  assert.deepEqual(liveIncidents(incidents, env, {}).map((i) => i.providerId), ["groq"], "openai has no key; the removed one is no provider");
  const off = { providers: { groq: { enabled: false } } } as never;
  assert.deepEqual(liveIncidents(incidents, env, off), [], "switched off: not failing now");
});

test("scheduledText says in words whether the last scheduled check passed, and when", () => {
  assert.equal(scheduledText(undefined), "Not checked by the schedule yet.");
  assert.equal(scheduledText({ failures: 0, checkedAt: new Date("2026-12-22T10:30:00Z") }), "Last scheduled check passed, 2026-12-22 10:30 UTC.");
  assert.equal(scheduledText({ failures: 3, checkedAt: new Date("2026-12-22T10:30:00Z") }), "Last scheduled check failed, 3 in a row, 2026-12-22 10:30 UTC.");
});
