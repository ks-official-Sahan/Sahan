import assert from "node:assert/strict";
import { test } from "node:test";

import type { Repos } from "@/lib/data/repos";

import { inlineMediaIds, syncPostMediaUsage } from "./media-ids";

test("inlineMediaIds collects library image ids once, in either quote style", () => {
  const html = `<p>a</p><img src="/a.png" data-media-id="m1"><IMG alt='x' data-media-id='m-2'><img data-media-id="m1" src="/a.png">`;
  assert.deepEqual(inlineMediaIds(html), ["m1", "m-2"]);
});

test("inlineMediaIds ignores look-alike attributes, other tags and malformed ids", () => {
  const html = [
    `<img data-media-idx="nope">`,
    `<img xdata-media-id="nope">`,
    `<div data-media-id="div-id"></div>`,
    `<img data-media-id="has space">`,
    `<img data-media-id=unquoted>`,
    `<img data-media-id="${"a".repeat(65)}">`,
    `<img data-media-id="">`,
  ].join("");
  assert.deepEqual(inlineMediaIds(html), []);
  assert.deepEqual(inlineMediaIds(""), []);
});

type Usage = { mediaId: string; entityType: string; entityId: string; field: string };

function fakeMedia(assets: Array<{ id: string; kind: string }>) {
  const calls: { cleared: Array<[string, string]>; recorded: Usage[][]; looked: string[][] } = { cleared: [], recorded: [], looked: [] };
  const media = {
    clearUsage: async (entityType: string, entityId: string) => void calls.cleared.push([entityType, entityId]),
    findMany: async (ids: string[]) => {
      calls.looked.push(ids);
      return assets.filter((asset) => ids.includes(asset.id));
    },
    recordUsages: async (usages: Usage[]) => void calls.recorded.push(usages),
  };
  return { tx: { media } as unknown as Pick<Repos, "media">, calls };
}

test("syncPostMediaUsage records the cover and existing body images, dropping unknown and non-image ids", async () => {
  const { tx, calls } = fakeMedia([
    { id: "cover", kind: "IMAGE" },
    { id: "body", kind: "IMAGE" },
    { id: "pdf", kind: "FILE" },
  ]);
  await syncPostMediaUsage(tx, "p1", "cover", `<img data-media-id="body"><img data-media-id="pdf"><img data-media-id="gone">`);

  assert.deepEqual(calls.cleared, [["Post", "p1"]]);
  assert.deepEqual(calls.looked, [["cover", "body", "pdf", "gone"]]);
  assert.deepEqual(calls.recorded, [[
    { mediaId: "cover", entityType: "Post", entityId: "p1", field: "cover" },
    { mediaId: "body", entityType: "Post", entityId: "p1", field: "body" },
  ]]);
});

test("syncPostMediaUsage only clears usage when the post references no media", async () => {
  const { tx, calls } = fakeMedia([]);
  await syncPostMediaUsage(tx, "p1", null, "<p>no images</p>");
  assert.deepEqual(calls.cleared, [["Post", "p1"]]);
  assert.deepEqual(calls.looked, []);
  assert.deepEqual(calls.recorded, []);
});

test("syncPostMediaUsage refuses a cover that is missing or not an image", async () => {
  for (const assets of [[], [{ id: "cover", kind: "FILE" }]]) {
    const { tx, calls } = fakeMedia(assets);
    await assert.rejects(syncPostMediaUsage(tx, "p1", "cover", ""), /The selected cover image is unavailable\./);
    assert.deepEqual(calls.recorded, []);
  }
});
