import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { trashedFile } from "@/lib/trash/media-file";

import { fileStore, resourceTypeOf } from "./files";
import type { MediaAccount } from "./registry";

const account = { id: "main", provider: "cloudinary", cloudName: "demo", apiKey: "k", apiSecret: "s", slot: 0, capBytes: null, readOnly: false, source: "environment" } as MediaAccount;

afterEach(() => mock.restoreAll());

test("video and audio are Cloudinary videos, images and documents are images", () => {
  assert.deepEqual((["VIDEO", "AUDIO", "IMAGE", "DOCUMENT"] as const).map(resourceTypeOf), ["video", "video", "image", "image"]);
});

// The wrong type answers "not_found", which reads as deleted, and leaves the file.
test("a lookup and a delete name the resource type", async () => {
  const paths: string[] = [];
  mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    paths.push(`${init?.method ?? "GET"} ${new URL(String(url)).pathname}`);
    return Response.json({ deleted: { "sahan/clip": "deleted" }, public_id: "sahan/clip", format: "mp4", bytes: 1, folder: "sahan", secure_url: "u" });
  });
  const store = fileStore(account);
  assert.equal((await store.inspect("sahan/clip", "video"))?.format, "mp4");
  assert.equal(await store.remove("sahan/clip", "video"), true);
  await store.remove("sahan/a", "image");
  assert.deepEqual(paths, ["GET /v1_1/demo/resources/video/upload/sahan/clip", "DELETE /v1_1/demo/resources/video/upload", "DELETE /v1_1/demo/resources/image/upload"]);
});

test("a purge deletes the file as its kind, and an old snapshot without one as an image", () => {
  const purged = (kind?: string) => trashedFile("MediaAsset", { asset: { provider: "CLOUDINARY", accountId: "main", publicId: "sahan/clip", kind } })?.resourceType;
  assert.deepEqual([purged("VIDEO"), purged("AUDIO"), purged("DOCUMENT"), purged()], ["video", "video", "image", "image"]);
});
