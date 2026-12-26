import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { Projects } from "../contents/projects";
import loader, { AUDIO, DIRS, EXT, SITE_ASSETS, assetUrl, photoUrl, tinyCopy, trackUrl } from "./image-loader.mjs";
import previews from "./works/previews.json";

const at = (size: string, name: string) => `${SITE_ASSETS}image/upload/f_auto,q_auto,${size},c_limit/v1/site/${name}`;

test("a site photo comes from Cloudinary, at the smallest listed width at or above the ask", () => {
  assert.equal(loader({ src: "/works/meto.webp", width: 640 }), at("w_768", "works/meto"));
  assert.equal(loader({ src: "/me/sahan-close-up.webp", width: 128 }), at("w_128", "me/sahan-close-up"));
  assert.equal(loader({ src: "/works/a.JPG", width: 3840 }), at("w_1920", "works/a"));
  assert.equal(photoUrl(`${SITE_ASSETS}image/upload/v1/site/works/meto`, 480), at("w_768", "works/meto"));
  assert.equal(photoUrl(`${SITE_ASSETS}image/upload/v1/site/:dir/:name`, 1920), at("w_1920", ":dir/:name"));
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

test("originals and music have an address without a transformation", () => {
  assert.equal(assetUrl("/me/sahan-card.jpg"), `${SITE_ASSETS}image/upload/v1/site/me/sahan-card`);
  assert.equal(assetUrl("/icons/x.png"), "/icons/x.png");
  assert.equal(trackUrl("/aud/cts.mp3"), `${SITE_ASSETS}video/upload/v1/site/aud/cts.mp3`);
});

test("only a Cloudinary photo has a tiny copy", () => {
  assert.equal(tinyCopy("https://res.cloudinary.com/demo/image/upload/v1/a.jpg"), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_24,c_limit/v1/a.jpg");
  assert.equal(tinyCopy("/works/meto.webp"), undefined);
});

test("no photo or track is left in the repo: `pnpm assets:upload` moves it to Cloudinary", () => {
  const left = [...DIRS, "aud"].flatMap((dir) => (existsSync(`public/${dir}`) ? readdirSync(`public/${dir}`) : []).filter((file) => EXT.test(file) || AUDIO.test(file)));
  assert.deepEqual(left, []);
});

test("every project photo was uploaded: it has a preview, under 1 KB", () => {
  const used = Projects.flatMap((project) => [project.image, ...(project.gallery ?? [])]).flatMap((image) => (image ? [image.src] : []));
  assert.ok(used.length > 0);
  assert.deepEqual(used.filter((src) => !(src in previews)), []);
  assert.ok(Object.values(previews).every((data) => data.length < 1024));
});
