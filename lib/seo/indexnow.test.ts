import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { forPost } from "@/lib/cache/plan";
import { absoluteSiteUrl, changedPages, isIndexNowConfigured, pingIndexNowWithStatus } from "./indexnow";

test("IndexNow gets the post and its list, not feeds, API or Markdown copies", () => {
  assert.deepEqual(changedPages(forPost("my-post")), ["/updates", "/updates/my-post"]);
});

test("route patterns and layout entries are not URLs", () => {
  assert.deepEqual(changedPages({ tags: [], paths: ["/works", "/works/[slug]", { path: "/", type: "layout" }] }), ["/works"]);
});

const before = process.env.INDEXNOW_KEY;
beforeEach(() => {
  process.env.INDEXNOW_KEY = "test-key";
});
afterEach(() => {
  mock.restoreAll();
  if (before === undefined) delete process.env.INDEXNOW_KEY;
  else process.env.INDEXNOW_KEY = before;
});

test("a ping sends each URL once to both engines and reports each answer", async () => {
  const sent: { host: string; keyLocation: string; urlList: string[] }[] = [];
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    if (url.includes("bing")) throw new Error("offline");
    return new Response(null, { status: 202 });
  });
  const result = await pingIndexNowWithStatus(["https://site.test/works", " https://site.test/works ", "", "https://site.test/cv"]);
  assert.deepEqual(result, {
    configured: true,
    submitted: 2,
    endpoints: [{ name: "bing", ok: false, status: null }, { name: "indexnow.org", ok: true, status: 202 }],
  });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].urlList, ["https://site.test/works", "https://site.test/cv"]);
  assert.equal(sent[0].host, "site.test");
  assert.equal(sent[0].keyLocation, "https://site.test/test-key.txt");
});

test("without a key, or with nothing to send, no engine is called", async () => {
  const fetched = mock.method(globalThis, "fetch", async () => new Response());
  assert.deepEqual(await pingIndexNowWithStatus([" "]), { configured: true, submitted: 0, endpoints: [] });
  process.env.INDEXNOW_KEY = " ";
  assert.equal(isIndexNowConfigured(), false);
  assert.deepEqual(await pingIndexNowWithStatus(["https://site.test/"]), { configured: false, submitted: 0, endpoints: [] });
  assert.equal(fetched.mock.callCount(), 0);
});

test("the home page has no trailing slash and a bare path gets one slash", () => {
  assert.equal(absoluteSiteUrl("/", "https://site.test/"), "https://site.test");
  assert.equal(absoluteSiteUrl("works", "https://site.test/"), "https://site.test/works");
});
