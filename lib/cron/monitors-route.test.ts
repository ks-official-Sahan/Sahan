import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

// The route loads the auth kit, which refuses to load without a secret. CI sets none.
process.env.AUTH_SECRET ??= "test-only-secret-test-only-secret-1234";

describe("cron monitors route", () => {
  test("answers 401 without the cron secret, for GET and POST", async () => {
    const { GET, POST } = await import("../../app/api/cron/monitors/route");
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "test-secret-value-that-is-long-enough";
    try {
      const req = new Request("https://example.test/api/cron/monitors");
      assert.equal((await GET(req)).status, 401);
      assert.equal((await POST(req)).status, 401);
      const wrong = new Request("https://example.test/api/cron/monitors", { headers: { authorization: "Bearer nope" } });
      assert.equal((await GET(wrong)).status, 401);
    } finally {
      if (previous === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previous;
    }
  });
});
