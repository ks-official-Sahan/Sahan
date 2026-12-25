import assert from "node:assert/strict";
import { test } from "node:test";

import { account, revision, upload } from "../scripts/cloud-assets.mjs";

const ACCOUNT = { cloud: "demo", key: "k", secret: "s" };
const photo = (name: string, body = name) => ({ name, file: `${name.split("/")[1]}.webp`, body: Buffer.from(body) });
const PHOTOS = [photo("me/a"), photo("works/b"), photo("works/c")];

function cloud(existing: string[], fail?: (url: string) => boolean) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (fail?.(url)) return new Response("api_secret=s", { status: 500 });
    return Response.json({ resources: existing.map((public_id) => ({ public_id })) });
  }) as unknown as typeof fetch;
  return { fake, calls, uploads: () => calls.filter((call) => call.init.method === "POST").map((call) => (call.init.body as FormData).get("public_id")) };
}

test("the account comes from the three variables or from the URL, and is null when incomplete", () => {
  assert.deepEqual(account({ CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s" }), ACCOUNT);
  assert.deepEqual(account({ CLOUDINARY_URL: "cloudinary://k:s@demo" }), ACCOUNT);
  assert.equal(account({ CLOUDINARY_CLOUD_NAME: "demo" }), null);
  assert.equal(account({}), null);
});

test("only missing photos are uploaded, signed, and never over an existing one", async () => {
  const folder = `site/${revision(PHOTOS)}`;
  const { fake, calls, uploads } = cloud([`${folder}/me/a`]);
  const result = await upload(PHOTOS, ACCOUNT, fake, () => 0);
  assert.deepEqual(result, { base: `https://res.cloudinary.com/demo/image/upload/v1/${folder}`, uploaded: 2 });
  assert.deepEqual(uploads().sort(), [`${folder}/works/b`, `${folder}/works/c`]);
  const form = calls.find((call) => call.init.method === "POST")!.init.body as FormData;
  assert.equal(form.get("overwrite"), "false");
  assert.match(String(form.get("signature")), /^[0-9a-f]{40}$/);
  assert.equal([...form.values()].includes("s"), false);
  assert.equal(calls.at(-1)!.url, `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_128,c_limit/v1/${folder}/me/a`);
});

test("a changed photo changes the folder", () => {
  assert.notEqual(revision(PHOTOS), revision([photo("me/a", "new"), ...PHOTOS.slice(1)]));
});

test("a refused list, upload or resize is an error that names no secret", async () => {
  for (const part of ["/resources/", "/image/upload", "res.cloudinary.com"]) {
    await assert.rejects(upload(PHOTOS, ACCOUNT, cloud([], (url) => url.includes(part)).fake), (error: Error) => /answered 500/.test(error.message) && !error.message.includes("api_secret"));
  }
});
