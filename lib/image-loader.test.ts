import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import loader, { DIRS, EXT, localLoader, photoLoader, tinyCopy } from "./image-loader.mjs";

test("local photos map to the smallest made width at or above the ask", () => {
  assert.equal(loader({ src: "/works/meto.webp", width: 640 }), "/w/works/meto-768.webp");
  assert.equal(loader({ src: "/me/sahan-full.webp", width: 384 }), "/w/me/sahan-full-384.webp");
  assert.equal(loader({ src: "/me/sahan-close-up.webp", width: 128 }), "/w/me/sahan-close-up-128.webp");
  assert.equal(loader({ src: "/works/meto.webp", width: 3840 }), "/w/works/meto-1920.webp");
});

test("png and jpeg sources map to their .webp copies", () => {
  assert.equal(loader({ src: "/me/sahan-full.png", width: 256 }), "/w/me/sahan-full-384.webp");
  assert.equal(loader({ src: "/works/a.JPG", width: 800 }), "/w/works/a-1280.webp");
  assert.equal(loader({ src: "/works/a.jpeg", width: 800 }), "/w/works/a-1280.webp");
});

test("cloudinary uploads get a width transform from cloudinary", () => {
  assert.equal(
    loader({ src: "https://res.cloudinary.com/demo/image/upload/v1/works/a.jpg", width: 768 }),
    "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_768,c_limit/v1/works/a.jpg"
  );
});

test("anything else goes out unchanged", () => {
  for (const src of ["https://bucket.example.com/a.webp", "/me/sahan.svg", "/de/cute-fox.jpg", "/works/sub/a.webp"])
    assert.equal(loader({ src, width: 640 }), src);
});

const CDN = "https://res.cloudinary.com/demo/image/upload/v1/site/abc";

test("uploaded photos come from Cloudinary, at the same widths as the local copies", () => {
  assert.equal(photoLoader({ src: "/works/meto.webp", width: 640 }, CDN), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_768,c_limit/v1/site/abc/works/meto");
  assert.equal(photoLoader({ src: "/icons/x.png", width: 640 }, CDN), "/icons/x.png");
  assert.equal(localLoader({ src: "/works/meto.webp", width: 640 }), "/w/works/meto-768.webp");
});

test("only a Cloudinary photo has a tiny copy", () => {
  assert.equal(tinyCopy("https://res.cloudinary.com/demo/image/upload/v1/a.jpg"), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_24,c_limit/v1/a.jpg");
  assert.equal(tinyCopy("/works/meto.webp"), undefined);
});

test("every site photo has a preview under 1 KB", async () => {
  const { default: previews } = await import("./works/previews.json", { with: { type: "json" } });
  const files = DIRS.flatMap((dir) => readdirSync(`public/${dir}`).filter((file) => EXT.test(file)).map((file) => `/${dir}/${file}`));
  assert.deepEqual(Object.keys(previews).sort(), files.sort());
  assert.ok(Object.values(previews).every((data) => data.length < 1024));
});
