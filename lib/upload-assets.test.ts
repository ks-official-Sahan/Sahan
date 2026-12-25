import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { WIDTHS } from "./image-loader.mjs";
import { account, upload } from "../scripts/upload-assets.mjs";

const ACCOUNT = { cloud: "demo", key: "k", secret: "s" };
const body = Buffer.from("photo");
const PHOTO = { src: "/works/a.webp", file: "public/works/a.webp", body };
const TRACK = { src: "/aud/a.mp3", file: "public/aud/a.mp3", body };
const md5 = createHash("md5").update(body).digest("hex");

function cloud({ etag = md5, type = "image/webp", fail }: { etag?: string; type?: string; fail?: (url: string) => boolean } = {}) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (fail?.(url)) return new Response("api_secret=s", { status: 500 });
    return init?.method === "POST" ? Response.json({ etag }) : new Response("x", { headers: { "content-type": type } });
  }) as unknown as typeof fetch;
  return { fake, calls };
}

test("the account comes from the three variables or from the URL, and is null when incomplete", () => {
  assert.deepEqual(account({ CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s" }), ACCOUNT);
  assert.deepEqual(account({ CLOUDINARY_URL: "cloudinary://k:s@demo" }), ACCOUNT);
  assert.equal(account({ CLOUDINARY_CLOUD_NAME: "demo" }), null);
  assert.equal(account({}), null);
});

test("a photo is uploaded signed, never over an existing one, and every size is made", async () => {
  const { fake, calls } = cloud();
  await upload(PHOTO, ACCOUNT, fake, () => 0);
  const form = calls[0].init!.body as FormData;
  assert.equal(calls[0].url, "https://api.cloudinary.com/v1_1/demo/image/upload");
  assert.equal(form.get("public_id"), "site/works/a");
  assert.equal(form.get("overwrite"), "false");
  assert.match(String(form.get("signature")), /^[0-9a-f]{40}$/);
  assert.equal([...form.values()].includes("s"), false);
  assert.equal(calls.length, 1 + WIDTHS.length);
});

test("music goes to the video endpoint and must come back as audio", async () => {
  const { fake, calls } = cloud({ type: "audio/mpeg" });
  await upload(TRACK, ACCOUNT, fake);
  assert.equal(calls[0].url, "https://api.cloudinary.com/v1_1/demo/video/upload");
  await assert.rejects(upload(TRACK, ACCOUNT, cloud({ type: "text/html" }).fake), /is not audio/);
});

test("a name that holds other bytes is refused, so the local file is kept", async () => {
  await assert.rejects(upload(PHOTO, ACCOUNT, cloud({ etag: "other" }).fake), /taken by another file/);
});

test("a refused upload or size is an error that names no secret", async () => {
  for (const part of ["api.cloudinary.com", "res.cloudinary.com"])
    await assert.rejects(upload(PHOTO, ACCOUNT, cloud({ fail: (url) => url.includes(part) }).fake), (error: Error) => /answered 500/.test(error.message) && !error.message.includes("api_secret"));
});
