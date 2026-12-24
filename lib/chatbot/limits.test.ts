import assert from "node:assert/strict";
import { test } from "node:test";

import { createRateLimit } from "@sahan-sac/auth-kit/cache/ratelimit";

import { LIMITS } from "@/lib/auth/kit-config";
import { getSettingDefault } from "@/lib/settings/schema";

import { chatCallerLimit, type ChatCaller } from "./limits";

const memory = () => createRateLimit(LIMITS, { redis: null, keyPrefix: "test:" }).limit;

async function allowed(callers: ChatCaller[], limit = memory()): Promise<number> {
  let passed = 0;
  for (const caller of callers) if ((await chatCallerLimit(caller, limit)) === null) passed += 1;
  return passed;
}

test("callers with no known IP and no cookie share one bucket, below the site's daily replies", async () => {
  const limit = memory();
  const passed = await allowed(Array.from({ length: 600 }, () => ({ ipKey: null, visitorId: null })), limit);
  assert.equal(passed, LIMITS["chat:anon"].max);
  assert.ok(passed < getSettingDefault("chatbot.config").dailyReplyLimit / 2);
  // Known callers are not held up by it.
  assert.equal(await allowed([{ ipKey: null, visitorId: "v1" }, { ipKey: "ip1", visitorId: null }], limit), 2);
});

test("each IP or visitor has a daily cap besides the ten-minute one", async () => {
  const seen: string[] = [];
  const limit = (async (name: string, key: string) => {
    seen.push(`${name} ${key}`);
    return { ok: name !== "chat:day", remaining: 0, resetSeconds: 60 };
  }) as never;
  assert.equal((await chatCallerLimit({ ipKey: "ip1", visitorId: "v1" }, limit))?.ok, false);
  assert.equal((await chatCallerLimit({ ipKey: null, visitorId: "v1" }, limit))?.ok, false);
  assert.deepEqual(seen, ["chat:ip ip1", "chat:day ip1", "chat:ip v1", "chat:day v1"]);
  assert.equal(LIMITS["chat:day"].windowSeconds, 86_400);
});
