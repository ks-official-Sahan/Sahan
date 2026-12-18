import assert from "node:assert/strict";
import { test } from "node:test";

import { projectMediaRefs } from "./project-media";

test("projectMediaRefs: cover and gallery, library images only", () => {
  assert.deepEqual(
    projectMediaRefs({ src: "/a.png", alt: "a", mediaId: "m1" }, [
      { src: "/b.png", alt: "b", mediaId: "m2" },
      { src: "/typed-by-hand.png", alt: "c" },
    ]),
    [
      { field: "image", mediaId: "m1", src: "/a.png" },
      { field: "gallery", mediaId: "m2", src: "/b.png" },
    ]
  );
});

test("projectMediaRefs: malformed stored JSON gives no references", () => {
  assert.deepEqual(projectMediaRefs(null, "nope"), []);
  assert.deepEqual(projectMediaRefs("x", [null, 3, { mediaId: 7 }, { mediaId: "" }]), []);
});
