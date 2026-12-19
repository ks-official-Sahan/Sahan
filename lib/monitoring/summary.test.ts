import assert from "node:assert/strict";
import test from "node:test";

import { fleetSummary, formatDuration, previewUrl, productFigures, productHealth } from "./summary";

const row = (over: Partial<Parameters<typeof productHealth>[0][number]> = {}) => ({
  status: "UP" as const,
  enabled: true,
  lastCheckedAt: new Date("2026-12-19T10:00:00Z"),
  kind: "HTTP" as const,
  config: { url: "https://example.com" },
  uptime24h: 100,
  latencyMs: 100,
  openIncidents: 0,
  ...over,
});

test("health: the worst enabled Monitor wins, disabled ones are ignored", () => {
  assert.deepEqual(productHealth([]), { state: "empty" });
  assert.deepEqual(productHealth([row({ enabled: false, status: "DOWN" })]), { state: "empty" });
  assert.deepEqual(productHealth([row(), row({ status: "UNKNOWN" })]), { state: "unknown", count: 1 });
  assert.deepEqual(productHealth([row({ status: "UNKNOWN" }), row({ status: "DOWN" })]), { state: "down", count: 1 });
  assert.deepEqual(productHealth([row(), row({ status: "DOWN", enabled: false })]), { state: "up" });
});

test("figures: worst uptime, mean latency, latest check, nulls skipped", () => {
  const f = productFigures([row({ uptime24h: 96.5, latencyMs: 200 }), row({ uptime24h: null, latencyMs: null, lastCheckedAt: new Date("2026-12-19T11:00:00Z") })]);
  assert.equal(f.total, 2);
  assert.equal(f.worstUptime24h, 96.5);
  assert.equal(f.meanLatencyMs, 200);
  assert.equal(f.lastCheckedAt?.toISOString(), "2026-12-19T11:00:00.000Z");
  assert.equal(productFigures([row({ lastCheckedAt: null, uptime24h: null })]).worstUptime24h, null);
});

test("fleet: counts across Products", () => {
  const s = fleetSummary([{ monitors: [row(), row({ status: "DOWN", openIncidents: 1, uptime24h: 90 })] as never }, { monitors: [] }]);
  assert.deepEqual(s, { products: 2, monitors: 2, up: 1, down: 1, openIncidents: 1, meanUptime24h: 95 });
});

test("preview URL: https HTTP Monitors only", () => {
  assert.equal(previewUrl({ kind: "HTTP", config: { url: "https://a.dev/x" } }), "https://a.dev/x");
  assert.equal(previewUrl({ kind: "HTTP", config: { url: "http://a.dev" } }), null);
  assert.equal(previewUrl({ kind: "HTTP", config: { url: "not a url" } }), null);
  assert.equal(previewUrl({ kind: "DNS", config: { url: "https://a.dev" } } as never), null);
});

test("duration", () => {
  assert.equal(formatDuration(30_000), "under a minute");
  assert.equal(formatDuration(45 * 60_000), "45m");
  assert.equal(formatDuration(3 * 3_600_000 + 12 * 60_000), "3h 12m");
  assert.equal(formatDuration(2 * 86_400_000 + 3_600_000), "2d 1h");
});

test("edge cases: no Products, a missing config, a clock that runs behind", () => {
  assert.deepEqual(fleetSummary([]), { products: 0, monitors: 0, up: 0, down: 0, openIncidents: 0, meanUptime24h: null });
  assert.equal(previewUrl({ kind: "HTTP", config: null }), null);
  assert.equal(previewUrl({ kind: "HTTP", config: { url: 42 } }), null);
  assert.equal(previewUrl({ kind: "HTTP", config: { url: "javascript:alert(1)" } }), null);
  assert.equal(formatDuration(-5_000), "under a minute");
  // Disabled Monitors never count toward incidents or uptime.
  const s = fleetSummary([{ monitors: [row({ enabled: false, status: "DOWN", openIncidents: 3, uptime24h: 10 })] as never }]);
  assert.deepEqual(s, { products: 1, monitors: 0, up: 0, down: 0, openIncidents: 0, meanUptime24h: null });
});
