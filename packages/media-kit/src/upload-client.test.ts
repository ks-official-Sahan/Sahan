import { strict as assert } from "node:assert";
import { afterEach, describe, it } from "node:test";

import { uploadToMediaLibrary, type RegisterUpload } from "./upload-client";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const cloudinarySign = (accountId: string) =>
  json({ ok: true, provider: "cloudinary", accountId, folder: "sahan", cloudName: "demo", apiKey: "k", params: { folder: "sahan" }, signature: "s" });
const bucketSign = (accountId: string) =>
  json({ ok: true, provider: "r2", accountId, folder: "sahan", key: "sahan/a.png", uploadUrl: "https://bucket.example/a.png", headers: {} });

/** Answers sign calls with `sign` and every other request with `send`; records the sign queries. */
function serve(sign: (call: number) => Response, send: () => Response): URLSearchParams[] {
  const queries: URLSearchParams[] = [];
  globalThis.fetch = (async (input: string) => {
    if (!input.startsWith("/api/admin/uploads/sign?")) return send();
    queries.push(new URLSearchParams(input.split("?")[1]));
    return sign(queries.length);
  }) as typeof fetch;
  return queries;
}

function recorder() {
  const calls: Parameters<RegisterUpload>[] = [];
  const register: RegisterUpload = async (...args) => {
    calls.push(args);
    return { ok: true, asset: { id: "m1", url: "https://cdn.example/a" } };
  };
  return { calls, register };
}

const png = new Blob(["x"], { type: "image/png" });

describe("uploadToMediaLibrary without a chosen account", () => {
  it("moves on past a failing account, naming each one it tried", async () => {
    let sends = 0;
    const queries = serve((call) => bucketSign(`acc-${call}`), () => new Response("", { status: ++sends < 3 ? 503 : 200 }));
    const { calls, register } = recorder();
    assert.deepEqual(await uploadToMediaLibrary(png, register, { alt: "A" }), { ok: true, mediaId: "m1", url: "https://cdn.example/a" });
    assert.deepEqual(queries.map((query) => query.get("skip")), [null, "acc-1", "acc-1,acc-2"]);
    assert.ok(queries.every((query) => !query.has("account")));
    assert.deepEqual(calls[0].slice(0, 4), ["sahan/a.png", "sahan", "A", "acc-3"]);
  });

  it("stops at once when the file itself is refused", async () => {
    const queries = serve(() => cloudinarySign("acc-1"), () => json({ error: { message: "Invalid image file" } }, 400));
    assert.deepEqual(await uploadToMediaLibrary(png, recorder().register), { ok: false, error: "Upload failed: Invalid image file" });
    assert.equal(queries.length, 1);
  });

  it("gives up after five accounts", async () => {
    const queries = serve((call) => bucketSign(`acc-${call}`), () => new Response("", { status: 503 }));
    assert.deepEqual(await uploadToMediaLibrary(png, recorder().register), { ok: false, error: "Upload failed (503)." });
    assert.equal(queries.length, 5);
  });

  it("adds the server's reason when no other account is left", async () => {
    serve((call) => (call === 1 ? bucketSign("acc-1") : json({ ok: false, error: "No other account." }, 507)), () => new Response("", { status: 503 }));
    assert.deepEqual(await uploadToMediaLibrary(png, recorder().register), { ok: false, error: "Upload failed (503). No other account." });
  });
});

describe("uploadToMediaLibrary with a chosen account", () => {
  it("asks for that account and stops with its message when the send fails", async () => {
    const queries = serve(() => bucketSign("acc-2"), () => new Response("", { status: 503 }));
    const { calls, register } = recorder();
    assert.deepEqual(await uploadToMediaLibrary(png, register, { accountId: "acc-2" }), { ok: false, error: "Upload failed (503)." });
    assert.deepEqual(queries.map((query) => [query.get("account"), query.get("skip")]), [["acc-2", null]]);
    assert.equal(calls.length, 0);
  });

  it("returns the server's refusal", async () => {
    const queries = serve(() => json({ ok: false, error: "Archive is full." }, 507), () => new Response(""));
    assert.deepEqual(await uploadToMediaLibrary(png, recorder().register, { accountId: "acc-2" }), { ok: false, error: "Archive is full." });
    assert.equal(queries.length, 1);
  });

  it("never sends the file to an account it did not choose", async () => {
    let sends = 0;
    serve(() => bucketSign("acc-1"), () => new Response("", { status: ++sends && 200 }));
    const result = await uploadToMediaLibrary(png, recorder().register, { accountId: "acc-2" });
    assert.equal(result.ok, false);
    assert.equal(sends, 0);
  });
});

it("a Cloudinary video tells register its resource type", async () => {
  serve(() => cloudinarySign("acc-1"), () => json({ public_id: "sahan/clip", resource_type: "video" }));
  const { calls, register } = recorder();
  await uploadToMediaLibrary(new Blob(["x"], { type: "video/mp4" }), register);
  assert.deepEqual(calls, [["sahan/clip", "sahan", undefined, "acc-1", "video"]]);
});
