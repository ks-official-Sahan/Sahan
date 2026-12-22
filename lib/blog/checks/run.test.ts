import assert from "node:assert/strict";
import { test } from "node:test";

import type { CheckablePost, CheckRules } from "@sahan-sac/blog-kit/checks";

import { isInternalHost } from "@/lib/webhooks/url-guard";

import { toCheckablePost } from "./extract";
import { MAX_LINKS, runPostCheck } from "./run";

const rules: CheckRules = { siteOrigins: ["https://site.dev"], ownEmails: [], ownPhones: [], isPrivateHost: isInternalHost, earlier: [] };
const withLinks = (...hrefs: string[]): CheckablePost => ({ texts: {}, links: hrefs.map((href) => ({ href })), images: [], hasCover: false });

test("a missing page is broken; a refusal or a timeout could not be checked", async () => {
  const messages: Record<string, string> = {
    "https://a.dev/gone": "HTTP 404",
    "https://a.dev/wall": "HTTP 403",
    "https://a.dev/linkedin": "HTTP 999",
    "https://a.dev/slow": "The operation was aborted due to timeout",
    "https://a.dev/internal": "Host resolves to a private address",
  };
  const { findings } = await runPostCheck(withLinks("https://a.dev/fine", ...Object.keys(messages)), {
    rules,
    fetchLink: async (url) => ({ ok: !(url in messages), latencyMs: 1, message: messages[url] ?? "HTTP 200" }),
  });
  assert.deepEqual(
    findings.map((finding) => [finding.kind, finding.place.href]),
    [
      ["broken-link", "https://a.dev/gone"],
      ["unchecked-link", "https://a.dev/wall"],
      ["unchecked-link", "https://a.dev/linkedin"],
      ["unchecked-link", "https://a.dev/slow"],
      ["unchecked-link", "https://a.dev/internal"],
    ]
  );
});

test("links over the maximum are not fetched, and the writer is told", async () => {
  let fetched = 0;
  const { findings } = await runPostCheck(withLinks(...Array.from({ length: MAX_LINKS + 3 }, (_, index) => `https://a.dev/${index}`)), {
    rules,
    fetchLink: async () => {
      fetched++;
      return { ok: true, latencyMs: 1, message: "HTTP 200" };
    },
  });
  assert.equal(fetched, MAX_LINKS);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /3 more/);
});

test("a private link is flagged and never fetched", async () => {
  const { findings } = await runPostCheck(withLinks("http://127.0.0.1/", "http://[::1]/", "http://nas.local/"), {
    rules,
    fetchLink: async () => assert.fail("fetched a private link"),
  });
  assert.deepEqual(findings.map((finding) => finding.kind), ["private-link", "private-link", "private-link"]);
});

test("toCheckablePost reads links, images and text from editor HTML, keeping blocks apart", () => {
  const post = toCheckablePost({
    title: "T",
    excerpt: "",
    content: '<p>one &amp; <strong>two</strong></p><p><a href="https://a.dev/?x=1&amp;y=2">three</a></p><img src="/i.png"><figure><img src="/j.png" alt="J"></figure>',
    coverMediaId: "",
    coverAlt: "left over",
    seoTitle: "",
    seoDescription: "",
  });
  assert.equal(post.texts.content?.trim(), "one & two\nthree");
  assert.deepEqual(post.links, [{ href: "https://a.dev/?x=1&y=2" }]);
  assert.deepEqual(post.images, [{ src: "/i.png", alt: "" }, { src: "/j.png", alt: "J" }]);
  assert.equal(post.hasCover, false);
  assert.equal(post.texts.coverAlt, "");
});
