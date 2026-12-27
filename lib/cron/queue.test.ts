import assert from "node:assert/strict";
import { test } from "node:test";

import { sendMessage } from "./queue";

const CONFIG = { token: "t", url: "https://q.example.com", cronSecret: "s" };

test("a message waits only when it asks to", async () => {
  const sent: Headers[] = [];
  const take = (async (_url: string, init: RequestInit) => (sent.push(new Headers(init.headers)), new Response())) as unknown as typeof fetch;
  const message = { path: "/api/cron/x", body: {}, retries: 2 };
  await sendMessage({ ...message, delaySeconds: 120 }, "https://site.example.com", CONFIG, take);
  await sendMessage({ ...message, delaySeconds: 0 }, "https://site.example.com", CONFIG, take);
  assert.deepEqual(sent.map((headers) => headers.get("Upstash-Delay")), ["120s", null]);
});
