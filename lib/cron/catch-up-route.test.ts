import assert from "node:assert/strict";
import { test } from "node:test";

process.env.AUTH_SECRET ??= "test-only-secret-test-only-secret-1234";

test("catch-up needs the cron secret, and refuses a malformed report", async () => {
  const { GET, POST } = await import("../../app/api/cron/catch-up/route");
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-secret-value-that-is-long-enough";
  try {
    const url = "https://example.test/api/cron/catch-up";
    assert.equal((await GET(new Request(url))).status, 401);
    assert.equal((await POST(new Request(url, { method: "POST", headers: { authorization: "Bearer nope" } }))).status, 401);
    const bad = new Request(url, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, body: '{"neon":{}}' });
    assert.equal((await POST(bad)).status, 400);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
