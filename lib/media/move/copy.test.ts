import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { StorageError } from "@sahan-sac/media-kit/storage";

import type { MediaAccount } from "../registry";
import { moveFiles, type StoredAt } from "./copy";

const CLOUD = { id: "cloud", provider: "cloudinary", cloudName: "one", apiKey: "k", apiSecret: "s", source: "panel" } as unknown as MediaAccount;
const BUCKET = { id: "bucket", provider: "r2", endpoint: "https://api.example.com", region: "auto", bucket: "b", accessKeyId: "id", secretAccessKey: "key", publicUrl: "https://media.example.com", source: "panel" } as unknown as MediaAccount;
const BODY = "the file's own bytes";
const PRINT = { bytes: BODY.length, sha256: createHash("sha256").update(BODY).digest("hex") };
const signal = AbortSignal.timeout(10_000);
const inCloud: StoredAt = { account: CLOUD, publicId: "sahan/a", url: "https://res.cloudinary.com/one/image/upload/v1/sahan/a.png", resourceType: "image" };
const inBucket: StoredAt = { account: BUCKET, publicId: "sahan/2026/12/a.png", url: "https://media.example.com/sahan/2026/12/a.png", resourceType: "image" };

function world(answer: () => Response) {
  const puts: string[] = [];
  const uploads: string[] = [];
  const fake = (async (_url: string, init: RequestInit = {}) => {
    if (init.method !== "PUT") return answer();
    puts.push(`${new Headers(init.headers).get("content-length")} ${await new Response(init.body).text()}`);
    return new Response("");
  }) as unknown as typeof fetch;
  const files = moveFiles({
    fetchFor: () => fake,
    fetch: fake,
    cloudinaryFor: () => ({ uploadFromUrl: async ({ url, publicId }) => (uploads.push(url), { public_id: publicId, secure_url: `https://res.cloudinary.com/one/image/upload/v2/${publicId}.png` }) as never }),
    remove: async () => true,
  });
  return { files, puts, uploads };
}
const sized = () => new Response(BODY, { headers: { "content-length": String(BODY.length) } });

test("Cloudinary to a bucket: the original bytes are streamed, with or without a stated length", async () => {
  for (const answer of [sized, () => new Response(BODY)]) {
    const { files, puts } = world(answer);
    assert.deepEqual(await files.copy(inCloud, { account: BUCKET, publicId: "sahan/2026/12/n.png", format: "png" }, signal), { ...PRINT, publicId: "sahan/2026/12/n.png", url: "https://media.example.com/sahan/2026/12/n.png" });
    assert.deepEqual(puts, [`${BODY.length} ${BODY}`]);
  }
});

test("to Cloudinary: it fetches the public address itself, and the source is still fingerprinted", async () => {
  const { files, uploads } = world(sized);
  assert.deepEqual(await files.copy(inBucket, { account: CLOUD, publicId: "sahan/n", format: "png" }, signal), { ...PRINT, publicId: "sahan/n", url: "https://res.cloudinary.com/one/image/upload/v2/sahan/n.png" });
  assert.deepEqual(uploads, [inBucket.url]);
});

test("a missing source is null; a refused, foreign or unknown file is an error, and nothing is written", async () => {
  const to = { account: BUCKET, publicId: "k", format: "png" };
  const missing = world(() => new Response("", { status: 404 }));
  assert.equal(await missing.files.copy(inCloud, to, signal), null);
  assert.equal(await missing.files.copy(inBucket, { account: CLOUD, publicId: "n", format: "png" }, signal), null);
  const kind = (expected: string) => (error: unknown) => error instanceof StorageError && error.kind === expected;
  await assert.rejects(world(() => new Response("", { status: 401 })).files.read(inCloud, signal), kind("rejected"));
  await assert.rejects(world(() => new Response("", { status: 503 })).files.read(inCloud, signal), kind("unavailable"));
  const ok = world(sized);
  await assert.rejects(ok.files.read({ ...inCloud, url: "https://res.cloudinary.com/two/image/upload/v1/a.png" }, signal), kind("rejected"));
  await assert.rejects(ok.files.copy(inCloud, { ...to, format: "exe" }, signal), kind("rejected"));
  assert.deepEqual([...missing.puts, ...missing.uploads, ...ok.puts], []);
});
