import assert from "node:assert/strict";
import { test } from "node:test";

import { pageMetadata, RSS_ALTERNATES } from "./metadata";

test("pageMetadata builds a canonical, Open Graph and Twitter card from one title and description", () => {
  const meta = pageMetadata("about", { title: "About", description: "Who I am." });
  assert.equal(meta.alternates?.canonical, "/about");
  // Every canonical repeats the feed link: Next merges alternates shallowly.
  assert.equal(meta.alternates?.types, RSS_ALTERNATES);
  assert.equal(meta.openGraph?.url, "/about");
  assert.deepEqual(meta.openGraph && "images" in meta.openGraph ? meta.openGraph.images : null, [{ url: "/opengraph-image", alt: meta.description }]);
  assert.equal((meta.title as { absolute: string }).absolute, meta.openGraph?.title);
  assert.equal(meta.twitter?.title, meta.openGraph?.title);
  assert.equal(meta.twitter && "card" in meta.twitter ? meta.twitter.card : null, "summary_large_image");
});

test("pageMetadata keeps a leading slash as is", () => {
  assert.equal(pageMetadata("/works", { title: "Works", description: "d" }).alternates?.canonical, "/works");
});
