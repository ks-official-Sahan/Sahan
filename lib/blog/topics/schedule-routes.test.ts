import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { blogQueueSchema, isPublicSetting } from "@/lib/settings/schema";

process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/test";
process.env.AUTH_SECRET ??= "test-only-secret-test-only-secret-1234";

test("both routes refuse a call without the cron secret", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-secret-value-that-is-long-enough";
  try {
    const daily = await import("../../../app/api/cron/blog-topics/route");
    const step = await import("../../../app/api/cron/blog-topics/step/route");
    for (const headers of [new Headers(), new Headers({ authorization: "Bearer wrong" })]) {
      const request = () => new Request("http://localhost/api/cron/blog-topics", { method: "POST", headers, body: "{}" });
      assert.equal((await daily.POST(request())).status, 401);
      assert.equal((await step.POST(request())).status, 401);
    }
    const bad = new Request("http://localhost/api/cron/blog-topics/step", { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, body: "not json" });
    assert.equal((await step.POST(bad)).status, 400);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("the schedule is off by default, private, and changed only with publishBlog", () => {
  assert.deepEqual(blogQueueSchema.parse({}), { enabled: false, length: "Medium", tone: "Professional" });
  assert.equal(isPublicSetting("blog.queue"), false);
  const source = readFileSync("lib/actions/blog-schedule.ts", "utf8");
  const gate = source.indexOf('authorizeAction("publishBlog")');
  assert.ok(gate > 0 && gate < source.indexOf("updateSetting(\"blog.queue\""));
  // The general reset needs only manageSettings, so it must not reach this key.
  assert.doesNotMatch(readFileSync("lib/actions/settings.ts", "utf8"), /blog\.queue/);
});
