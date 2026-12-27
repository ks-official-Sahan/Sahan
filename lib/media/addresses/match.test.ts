import assert from "node:assert/strict";
import { test } from "node:test";

import { correctAddresses, usesAddress } from "./match";

const CLOUD = "https://res.cloudinary.com/one/image/upload";
const OLD = `${CLOUD}/v1700000000/sahan/a.b_c.jpg`;
const NEW = "https://res.cloudinary.com/two/image/upload/v1800000000/sahan/new.jpg";
const BUCKET = "https://media.example.com/sahan/2026/12/0123456789abcdef01234567.jpg";
const BUCKET_2 = "https://other.example.com/files/sahan/2026/12/fedcba987654321001234567.jpg";

const swap = (text: string, from = OLD, to = NEW) => correctAddresses(text, [{ from, to }]);

test("the exact address is replaced wherever it stands in a text", () => {
  assert.equal(swap(`<p>x</p><img src="${OLD}" alt="a"><a href='${OLD}'>see ${OLD}.</a>`), `<p>x</p><img src="${NEW}" alt="a"><a href='${NEW}'>see ${NEW}.</a>`);
  assert.equal(swap(`${BUCKET}?dl=1 ${BUCKET}#p`, BUCKET, BUCKET_2), `${BUCKET_2}?dl=1 ${BUCKET_2}#p`);
});

test("a Cloudinary address keeps its transformation, format and place in a srcset", () => {
  assert.equal(
    swap(`${CLOUD}/f_auto,q_auto,w_480,c_limit/v1700000000/sahan/a.b_c.jpg 480w, ${CLOUD}/c_fill,g_auto/e_blur:200/v1700000000/sahan/a.b_c.webp 960w`),
    "https://res.cloudinary.com/two/image/upload/f_auto,q_auto,w_480,c_limit/v1800000000/sahan/new.jpg 480w, https://res.cloudinary.com/two/image/upload/c_fill,g_auto/e_blur:200/v1800000000/sahan/new.webp 960w",
  );
  // Without a version, with another one, or without a format, it is still the same file.
  assert.equal(swap(`${CLOUD}/sahan/a.b_c.jpg ${CLOUD}/v1/sahan/a.b_c`), `${NEW} https://res.cloudinary.com/two/image/upload/v1800000000/sahan/new`);
});

test("a Cloudinary address with a variable is the same file", () => {
  assert.equal(swap(`${CLOUD}/$width_200/c_scale,w_$width/v1/sahan/a.b_c.jpg`), "https://res.cloudinary.com/two/image/upload/$width_200/c_scale,w_$width/v1800000000/sahan/new.jpg");
});

test("moved to a bucket, a transformed address becomes the plain new one", () => {
  assert.equal(swap(`${CLOUD}/w_480/v1700000000/sahan/a.b_c.webp`, OLD, BUCKET), BUCKET);
  assert.equal(swap(BUCKET, BUCKET, OLD), OLD);
});

test("an address of another file is left alone, also when it starts the same", () => {
  const others = [
    `${OLD}x`,
    `${OLD}/more.jpg`,
    `${CLOUD}/v1700000000/sahan/a.b_c-2.jpg`,
    `${CLOUD}/v1700000000/sahan/a.b_c.d.jpg`,
    `${CLOUD}/v1700000000/sahan/aXb_c.jpg`,
    // A folder, not a transformation.
    `${CLOUD}/v1700000000/w_480/sahan/a.b_c.jpg`,
    `${CLOUD}/my_folder/sahan/a.b_c.jpg`,
    `https://res.cloudinary.com/three/image/upload/v1700000000/sahan/a.b_c.jpg`,
    `https://res.cloudinary.com/one/video/upload/v1700000000/sahan/a.b_c.jpg`,
  ];
  for (const other of others) {
    assert.equal(swap(other), other);
    assert.equal(usesAddress(other, OLD), false, other);
  }
  // Ids are case-sensitive, and an upper-case extension is still one.
  assert.equal(swap(OLD.replace("sahan/a", "sahan/A")), OLD.replace("sahan/a", "sahan/A"));
  assert.equal(swap(`${CLOUD}/w_9/v1/x.JPG`, `${CLOUD}/v1/x.JPG`), "https://res.cloudinary.com/two/image/upload/w_9/v1800000000/sahan/new.jpg");
  assert.equal(swap(`${BUCKET}.bak ${BUCKET}2`, BUCKET, BUCKET_2), `${BUCKET}.bak ${BUCKET}2`);
});

test("video and raw files are matched by their own type", () => {
  const video = "https://res.cloudinary.com/one/video/upload/v1/sahan/clip.mp4";
  assert.ok(usesAddress("https://res.cloudinary.com/one/video/upload/so_2/v1/sahan/clip.jpg", video));
  const raw = "https://res.cloudinary.com/one/raw/upload/v1/sahan/data.csv";
  assert.ok(usesAddress(`x ${raw}`, raw));
  assert.equal(usesAddress(`${raw}.zip`, raw), false);
});

test("a late save is corrected at any depth, without chaining one pair into the next", () => {
  const moves = [{ from: OLD, to: BUCKET }, { from: BUCKET, to: BUCKET_2 }];
  const at = new Date();
  assert.deepEqual(correctAddresses({ image: { src: OLD, alt: "a" }, gallery: [{ src: BUCKET }], n: 1, none: null, at }, moves), {
    image: { src: BUCKET, alt: "a" },
    gallery: [{ src: BUCKET_2 }],
    n: 1,
    none: null,
    at,
  });
  const same = { title: "No address" };
  assert.equal(correctAddresses(same, moves), same);
  assert.equal(correctAddresses(OLD, []), OLD);
});

test("an address that could change more than itself is refused", () => {
  for (const bad of ["", "/works/a.jpg", "http://a.example/x.jpg", "https://a.example", "https://a.example/", 'https://a.example/x.jpg" onerror="y', "https://a.example/<b>", "https://a.example/x.jpg?a=1&b=2"]) {
    assert.throws(() => swap("x", bad, NEW), /address/, bad);
    assert.throws(() => swap("x", OLD, bad), /address/, bad);
  }
});
