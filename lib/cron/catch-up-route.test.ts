import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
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

test("no route asks for more than the 60 seconds this Vercel plan accepts", () => {
  const limits = readdirSync("app", { recursive: true, encoding: "utf8" })
    .filter((file) => /(^|[\\/])(route|page|layout)\.tsx?$/.test(file))
    .flatMap((file) => {
      const found = /export const maxDuration = (\d+)/.exec(readFileSync(path.join("app", file), "utf8"));
      return found ? [{ file, seconds: Number(found[1]) }] : [];
    });
  assert.ok(limits.length > 10);
  assert.deepEqual(limits.filter(({ seconds }) => seconds > 60), []);
});
