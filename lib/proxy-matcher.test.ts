import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { test } from "node:test";

// Next sets this before it loads its own modules; a plain test run does not.
Object.assign(globalThis, { AsyncLocalStorage });
process.env.AUTH_SECRET ??= "test-only-secret-test-only-secret-1234";

const matches = async (url: string) => {
  const { config } = await import("../proxy");
  const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server");
  return unstable_doesMiddlewareMatch({ config, url, nextConfig: {} });
};

test("public files and share images skip the proxy", async () => {
  for (const path of [
    "/robots.txt",
    "/sitemap.xml",
    "/sitemaps/sitemap/first.xml",
    "/opengraph-image-1ycygp",
    "/about/opengraph-image",
    "/works/opengraph-image-abc123",
    "/works/meto/opengraph-image-abc123",
    "/updates/a-post/opengraph-image-abc123",
  ])
    assert.equal(await matches(path), false, path);
});

test("pages, the admin, the API and previews always reach the proxy", async () => {
  for (const path of [
    "/",
    "/about",
    "/works/meto",
    "/updates/a-post",
    "/admin",
    "/admin/login",
    "/admin/opengraph-image",
    "/admin/robots.txt",
    "/admin/sitemaps/x",
    "/admin/works/opengraph-image-abc",
    "/api/admin/blog",
    "/api/opengraph-image",
    "/api/admin/sitemap.xml",
    "/api/contact",
    "/preview/a-post",
    "/preview/opengraph-image",
    "/robots.txt/admin",
    // A file ending never hides a gated path: the IP allowlist, the unlock gate and the origin check live in the proxy.
    "/admin/x.png",
    "/admin/blog/x.js",
    "/api/admin/blog/x/revisions/y.css",
    "/api/contact.png",
    "/preview/post/x.svg",
  ])
    assert.equal(await matches(path), true, path);
});
