import assert from "node:assert/strict";
import { test } from "node:test";

import { forPost } from "@/lib/cache/plan";
import { changedPages } from "./indexnow";

test("IndexNow gets the post and its list, not feeds, API or Markdown copies", () => {
  assert.deepEqual(changedPages(forPost("my-post")), ["/updates", "/updates/my-post"]);
});

test("route patterns and layout entries are not URLs", () => {
  assert.deepEqual(changedPages({ tags: [], paths: ["/works", "/works/[slug]", { path: "/", type: "layout" }] }), ["/works"]);
});
