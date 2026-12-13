import assert from "node:assert/strict";
import { test } from "node:test";

import { decide, SCHEDULES, siteOrigin, stale, sync } from "../../scripts/qstash-schedules.mjs";

test("syncs only on Vercel production with a token, unless forced", () => {
  assert.equal(decide({ VERCEL: "1", VERCEL_ENV: "production" }).run, false);
  assert.equal(decide({ QSTASH_TOKEN: "t", VERCEL: "1", VERCEL_ENV: "production" }).run, true);
  assert.equal(decide({ QSTASH_TOKEN: "t", VERCEL: "1", VERCEL_ENV: "preview" }).run, false);
  assert.equal(decide({ QSTASH_TOKEN: "t" }).run, false);
  assert.equal(decide({ QSTASH_TOKEN: "t", QSTASH_SYNC: "true" }).run, true);
  assert.equal(decide({ QSTASH_TOKEN: "t", QSTASH_SYNC: "false", VERCEL: "1", VERCEL_ENV: "production" }).run, false);
});

test("site origin: SITE_URLS first, then the Vercel production host; https only", () => {
  assert.deepEqual(siteOrigin({ SITE_URLS: "https://a.com, https://b.com" }), { origin: "https://a.com" });
  assert.deepEqual(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "c.com" }), { origin: "https://c.com" });
  assert.ok(siteOrigin({ SITE_URLS: "http://a.com" }).error);
  assert.ok(siteOrigin({}).error);
});

test("stale: drops hand-made and removed cron schedules for this site only", () => {
  const existing = [
    { scheduleId: "sahan-monitors", destination: "https://a.com/api/cron/monitors" },
    { scheduleId: "scd_manual", destination: "https://a.com/api/cron/monitors" },
    { scheduleId: "sahan-old-job", destination: "https://a.com/api/cron/old" },
    { scheduleId: "scd_other", destination: "https://other.com/api/cron/monitors" },
    { scheduleId: "scd_mine", destination: "https://a.com/api/other" },
  ];
  assert.deepEqual(stale(existing, "https://a.com").map((s: { scheduleId: string }) => s.scheduleId), ["scd_manual", "sahan-old-job"]);
  assert.ok(SCHEDULES.every((s: { id: string }) => s.id.startsWith("sahan-")));
});

test("skips without failing when there is no token", async () => {
  const lines: string[] = [];
  const ok = await sync({}, { log: (l: string) => lines.push(l), warn: (l: string) => lines.push(l) } as unknown as Console);
  assert.equal(ok, true);
  assert.match(lines[0], /skipped/);
});
