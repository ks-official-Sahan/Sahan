import assert from "node:assert/strict";
import { test } from "node:test";

import { loadLibraryImage } from "./image";

const asset = (url: string, kind = "IMAGE") => ({ id: "m1", kind, url }) as never;

function setup(found: ReturnType<typeof asset> | null, reply: () => Response) {
  const fetched: string[] = [];
  return {
    fetched,
    deps: {
      media: { find: async () => found, findByUrl: async () => found },
      absoluteUrl: async (path: string) => `https://site.test${path}`,
      fetch: (async (url: string) => {
        fetched.push(url);
        return reply();
      }) as unknown as typeof fetch,
    },
  };
}

const png = () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });

test("an address outside the media library is never fetched", async () => {
  const { deps, fetched } = setup(null, png);
  assert.equal((await loadLibraryImage({ src: "http://169.254.169.254/latest" }, deps)).ok, false);
  assert.deepEqual(fetched, []);
});

test("the saved address is fetched, whatever the request says", async () => {
  const { deps, fetched } = setup(asset("/icons/a.png"), png);
  const result = await loadLibraryImage({ mediaId: "m1", src: "https://evil.test/x.png" }, deps);
  assert.deepEqual(result, { ok: true, image: { mimeType: "image/png", base64: "AQID" } });
  assert.deepEqual(fetched, ["https://site.test/icons/a.png"]);
});

test("a site photo is read from Cloudinary, since its old address only redirects there", async () => {
  const { deps, fetched } = setup(asset("/works/a.webp"), png);
  assert.equal((await loadLibraryImage({ mediaId: "m1", src: "/works/a.webp" }, deps)).ok, true);
  assert.match(fetched[0], /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/f_jpg,q_auto,w_1024,c_limit\/v1\/site\/works\/a$/);
});

test("a video, a wrong type, an oversized file and a failed request are refused", async () => {
  assert.equal((await loadLibraryImage({ mediaId: "m1", src: "x" }, setup(asset("/a.mp4", "VIDEO"), png).deps)).ok, false);
  const replies = [
    () => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }),
    () => new Response(new Uint8Array(3_500_001), { headers: { "content-type": "image/png" } }),
    () => new Response(null, { status: 404 }),
    () => {
      throw new Error("network");
    },
  ];
  for (const reply of replies) assert.equal((await loadLibraryImage({ mediaId: "m1", src: "x" }, setup(asset("/a.png"), reply).deps)).ok, false);
});
