import { test } from "node:test";
import assert from "node:assert/strict";

import { createAddressCheck, guardedFetch } from "./address";

const publicHost = async () => ["93.184.216.34"];
const privateHost = async () => ["10.0.0.5"];

test("an https address on a public host passes", async () => {
  await assert.doesNotReject(createAddressCheck(publicHost)("https://gw.example.com/v1"));
});

test("http is refused even for a public host", async () => {
  await assert.rejects(createAddressCheck(publicHost)("http://gw.example.com"));
});

test("a literal private address is refused", async () => {
  await assert.rejects(createAddressCheck(publicHost)("https://192.168.1.10/v1"));
});

test("a name that resolves to a private address is refused", async () => {
  await assert.rejects(createAddressCheck(privateHost)("https://internal.example.com"));
});

test("credentials in the address are refused", async () => {
  await assert.rejects(createAddressCheck(publicHost)("https://user:pw@gw.example.com"));
});

test("a pass is remembered for a few minutes, a refusal is not", async () => {
  let calls = 0;
  let clock = 0;
  const check = createAddressCheck(async () => (calls++, ["93.184.216.34"]), () => clock, 5 * 60_000);
  await check("https://gw.example.com");
  await check("https://gw.example.com");
  assert.equal(calls, 1);
  clock = 5 * 60_000 + 1;
  await check("https://gw.example.com");
  assert.equal(calls, 2);
});

test("a redirect from a saved address is not followed; other hosts pass through unchanged", async () => {
  const seen: Array<{ url: string; redirect: unknown }> = [];
  const base = (async (url: string, init?: RequestInit) => {
    seen.push({ url, redirect: init?.redirect });
    return new Response("ok", { status: url.includes("gw.example.com") ? 302 : 200 });
  }) as typeof fetch;
  const guarded = guardedFetch(new Set(["https://gw.example.com"]), base, publicHost);
  await assert.rejects(guarded("https://gw.example.com/v1/models", { method: "GET" }), /redirect/);
  assert.equal(seen[0].redirect, "manual");
  const other = await guarded("https://api.example.org/v1/models", { method: "GET" });
  assert.equal(other.status, 200);
  assert.equal(seen[1].redirect, undefined);
});

test("a saved address that now resolves privately is refused before any request", async () => {
  let called = false;
  const base = (async () => ((called = true), new Response("ok"))) as unknown as typeof fetch;
  await assert.rejects(guardedFetch(new Set(["https://gw.example.com"]), base, privateHost)("https://gw.example.com/v1"), /private address/);
  assert.equal(called, false);
});
