import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

import { GET, POST } from "../../app/api/cron/monitors/route";

describe("cron monitors route", () => {
  test("answers 401 without the cron secret, for GET and POST", async () => {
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
