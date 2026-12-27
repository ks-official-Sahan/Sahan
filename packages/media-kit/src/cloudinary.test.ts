import { describe, it, mock } from "node:test";
import { strict as assert } from "node:assert";

import { CloudinaryClient, type FetchFn } from "./cloudinary";
import { StorageError } from "./storage";

const CONFIG = { cloudName: "demo", apiKey: "key123", apiSecret: "secret456" };

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response;
}

describe("CloudinaryClient", () => {
  it("every request carries an AbortSignal", async () => {
    const calls: RequestInit[] = [];
    const fetchFn: FetchFn = (async (_url: string, init?: RequestInit) => {
      calls.push(init ?? {});
      return jsonResponse({ deleted: { abc: "deleted" } });
    }) as FetchFn;

    const client = new CloudinaryClient({ ...CONFIG, fetch: fetchFn });
    await client.getAsset("abc");
    await client.deleteAsset("abc");
    await client.uploadBase64({ dataUri: "data:image/png;base64,AAAA", folder: "sahan" });

    assert.equal(calls.length, 3);
    for (const call of calls) assert(call.signal instanceof AbortSignal, "request missing AbortSignal");
  });

  it("getAsset is null only for a 404; an outage throws with its kind", async () => {
    const answering = (status: number, body = "") =>
      new CloudinaryClient({ ...CONFIG, fetch: (async () => new Response(body, { status })) as FetchFn }).getAsset("abc");
    const kindOf = (kind: string) => (error: unknown) => error instanceof StorageError && error.kind === kind;

    assert.equal(await answering(404), null);
    await assert.rejects(answering(500), kindOf("unavailable"));
    await assert.rejects(answering(420), kindOf("rate-limited"));
    await assert.rejects(answering(401), kindOf("auth"));
    const offline = new CloudinaryClient({
      ...CONFIG,
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as FetchFn,
    });
    await assert.rejects(offline.getAsset("abc"), kindOf("unavailable"));
  });

  it("getAsset reads the upload delivery type and encodes each path segment", async () => {
    const urls: string[] = [];
    const fetchFn: FetchFn = (async (url: string) => {
      urls.push(url);
      return jsonResponse({ public_id: "sahan/a b", secure_url: "https://res.cloudinary.com/x.png" });
    }) as FetchFn;
    const asset = await new CloudinaryClient({ ...CONFIG, fetch: fetchFn }).getAsset("sahan/a b");
    assert.equal(urls[0], `https://api.cloudinary.com/v1_1/${CONFIG.cloudName}/resources/image/upload/sahan/a%20b`);
    assert.equal(asset?.public_id, "sahan/a b");
  });

  it("deleteAsset returns true for deleted and not_found, false on non-OK", async () => {
    const deleted = new CloudinaryClient({
      ...CONFIG,
      fetch: (async () => jsonResponse({ deleted: { abc: "deleted" } })) as FetchFn,
    });
    assert.equal(await deleted.deleteAsset("abc"), true);

    const notFound = new CloudinaryClient({
      ...CONFIG,
      fetch: (async () => jsonResponse({ deleted: { abc: "not_found" } })) as FetchFn,
    });
    assert.equal(await notFound.deleteAsset("abc"), true);

    const onWarn = mock.fn();
    const failed = new CloudinaryClient({
      ...CONFIG,
      fetch: (async () => jsonResponse({}, false, 500)) as FetchFn,
      onWarn,
    });
    assert.equal(await failed.deleteAsset("abc"), false);
    assert.equal(onWarn.mock.calls.length, 1);
  });

  it("looks up and deletes a video by its resource type", async () => {
    const urls: string[] = [];
    const fetchFn = (async (url: string) => {
      urls.push(url);
      return jsonResponse({ public_id: "sahan/clip", deleted: { "sahan/clip": "deleted" } });
    }) as FetchFn;
    const client = new CloudinaryClient({ ...CONFIG, fetch: fetchFn });
    await client.getAsset("sahan/clip", "video");
    assert.equal(await client.deleteAsset("sahan/clip", "video"), true);
    await client.deleteAsset("sahan/clip");
    const base = "https://api.cloudinary.com/v1_1/demo/resources";
    assert.deepEqual(urls, [
      `${base}/video/upload/sahan/clip`,
      `${base}/video/upload?public_ids%5B%5D=sahan%2Fclip`,
      `${base}/image/upload?public_ids%5B%5D=sahan%2Fclip`,
    ]);
  });

  it("listAssets pages through a prefix", async () => {
    const row = { public_id: "site/song", format: "mp3", bytes: 10, resource_type: "video", secure_url: "https://res.cloudinary.com/demo/video/upload/site/song.mp3", created_at: "2026-01-01T00:00:00Z" };
    const urls: URL[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      assert(init?.signal instanceof AbortSignal);
      urls.push(new URL(url));
      return jsonResponse(urls.length === 1 ? { resources: [row], next_cursor: "c1" } : { resources: [] });
    }) as FetchFn;
    const client = new CloudinaryClient({ ...CONFIG, fetch: fetchFn });

    assert.deepEqual(await client.listAssets({ prefix: "site/", resourceType: "video" }), { assets: [row], nextCursor: "c1" });
    assert.deepEqual(await client.listAssets({ prefix: "site/", cursor: "c1" }), { assets: [], nextCursor: null });
    assert.deepEqual(
      urls.map((url) => [url.pathname, Object.fromEntries(url.searchParams)]),
      [
        ["/v1_1/demo/resources/video/upload", { prefix: "site/", max_results: "500" }],
        ["/v1_1/demo/resources/image/upload", { prefix: "site/", max_results: "500", next_cursor: "c1" }],
      ]
    );
  });

  it("listAssets throws on any failure, so an outage never reads as an empty folder", async () => {
    const listing = (status: number, body: string) =>
      new CloudinaryClient({ ...CONFIG, fetch: (async () => new Response(body, { status })) as FetchFn }).listAssets({ prefix: "site/" });
    const kindOf = (kind: string) => (error: unknown) => error instanceof StorageError && error.kind === kind;
    await assert.rejects(listing(420, ""), kindOf("rate-limited"));
    await assert.rejects(listing(404, ""), kindOf("unavailable"));
    await assert.rejects(listing(200, "{}"), kindOf("unavailable"));
    await assert.rejects(listing(200, "<html>"), kindOf("unavailable"));
  });

  it("uploadBase64 returns null and calls onWarn on non-OK", async () => {
    const onWarn = mock.fn();
    const client = new CloudinaryClient({
      ...CONFIG,
      fetch: (async () => jsonResponse({ error: { message: "Invalid Signature" } }, false, 401)) as FetchFn,
      onWarn,
    });

    const result = await client.uploadBase64({ dataUri: "data:image/png;base64,AAAA", folder: "sahan" });
    assert.equal(result, null);
    assert.equal(onWarn.mock.calls.length, 1);
    assert.equal(onWarn.mock.calls[0].arguments[0], "cloudinary upload failed");
  });

  it("onWarn defaults to a no-op when not provided", async () => {
    const client = new CloudinaryClient({
      ...CONFIG,
      fetch: (async () => jsonResponse({}, false, 500)) as FetchFn,
    });
    // No onWarn passed: must not throw.
    assert.equal(await client.deleteAsset("abc"), false);
  });

  it("constructor with missing credentials throws on use", async () => {
    const client = new CloudinaryClient({ cloudName: "", apiKey: "", apiSecret: "" });
    await assert.rejects(() => client.getAsset("abc"), /not configured/);
    await assert.rejects(() => client.deleteAsset("abc"), /not configured/);
    await assert.rejects(() => client.listAssets({ prefix: "site/" }), /not configured/);
    await assert.rejects(() => client.uploadBase64({ dataUri: "data:image/png;base64,AAAA", folder: "sahan" }), /not configured/);
  });

  it("uploadFromUrl hands Cloudinary the address and says why it failed", async () => {
    const calls: Array<{ url: string; body: URLSearchParams }> = [];
    const answers = [new Response(JSON.stringify({ public_id: "sahan/aa", secure_url: "https://res.cloudinary.com/demo/video/upload/v1/sahan/aa.mp4" })), new Response("Invalid video file", { status: 400 })];
    const client = new CloudinaryClient({ ...CONFIG, fetch: (async (url: string, init: RequestInit) => (calls.push({ url, body: init.body as URLSearchParams }), answers.shift()!)) as unknown as FetchFn });
    const input = { url: "https://media.example.com/a.mp4", publicId: "sahan/aa", resourceType: "video" as const, signal: AbortSignal.timeout(1000) };
    assert.equal((await client.uploadFromUrl(input)).public_id, "sahan/aa");
    assert.equal(calls[0].url, "https://api.cloudinary.com/v1_1/demo/video/upload");
    assert.equal(calls[0].body.get("file"), input.url);
    assert.equal(calls[0].body.get("public_id"), "sahan/aa");
    assert.ok(calls[0].body.get("signature"));
    assert.ok(!calls[0].body.toString().includes(CONFIG.apiSecret));
    await assert.rejects(client.uploadFromUrl(input), (error) => error instanceof StorageError && error.kind === "rejected");
  });
});
