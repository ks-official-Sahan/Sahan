import assert from "node:assert/strict";
import test from "node:test";

import { checkPost, linksToFetch, type CheckablePost, type CheckRules } from "./checks";

const rules: CheckRules = {
  siteOrigins: ["https://site.dev", "https://www.site.dev"],
  ownEmails: ["me@site.dev"],
  ownPhones: ["+94768701148"],
  isPrivateHost: (host) => host === "localhost" || host.startsWith("192.168.") || host.startsWith("10."),
  earlier: [],
};
const post = (part: Partial<CheckablePost> & { content?: string }): CheckablePost => ({
  texts: { title: "A title", content: part.content ?? "", ...part.texts },
  links: part.links ?? [],
  images: part.images ?? [],
  hasCover: part.hasCover ?? false,
});
const found = (part: Parameters<typeof post>[0], over: Partial<CheckRules> = {}) => checkPost(post(part), { ...rules, ...over });
const kinds = (part: Parameters<typeof post>[0]) => found(part).map((finding) => finding.kind);

test("a clean post has no findings", () => {
  assert.deepEqual(found({ content: "Node.js 22.1.0 shipped on 2026-12-23. See https://nodejs.org/en/blog/1234567890.", images: [{ src: "/a.png", alt: "A chart" }] }), []);
});

test("a secret is flagged once with its place, and never repeated in the message", () => {
  const secret = "ghp_" + "FAKE1fake2".repeat(3);
  const [finding, ...rest] = found({ content: `Use ${secret} or ${secret}.` });
  assert.equal(finding.kind, "secret");
  assert.deepEqual(finding.place, { field: "content", text: secret });
  assert.ok(!finding.message.includes(secret));
  assert.deepEqual(rest, []);
});

test("private, local, credential and preview links are flagged in text and in links", () => {
  for (const text of ["http://localhost:3000/x", "localhost:3000", "192.168.1.20", "http://10.0.0.5/", "https://u:p@other.dev/", "https://site.dev/preview/abc"]) {
    assert.deepEqual(kinds({ content: `Open ${text}, please.` }), ["private-link"], text);
  }
  const [finding] = found({ links: [{ href: "http://192.168.0.1/router" }] });
  assert.equal(finding.kind, "private-link");
  assert.deepEqual(finding.place, { field: "content", href: "http://192.168.0.1/router" });
  assert.deepEqual(kinds({ content: "It scored 10.5/10 today." }), []);
});

test("admin addresses of this site are flagged, those of other sites are not", () => {
  assert.deepEqual(kinds({ links: [{ href: "/admin/blog" }] }), ["admin-link"]);
  assert.deepEqual(kinds({ content: "See www.site.dev/admin for more." }), ["admin-link"]);
  assert.deepEqual(kinds({ links: [{ href: "https://other.dev/admin" }, { href: "/administration" }] }), []);
});

test("emails and phones are flagged, except the site's own and documentation examples", () => {
  assert.deepEqual(kinds({ content: "Write to someone@gmail.com or call +94 77 123 4567 or (555) 123-4567." }), ["email", "phone", "phone"]);
  assert.deepEqual(kinds({ links: [{ href: "mailto:someone@gmail.com" }, { href: "tel:+94771234567" }] }), ["email", "phone"]);
  assert.deepEqual(
    kinds({
      content: "ME@site.dev, +94 76-870-1148, 076 870 1148, user@example.com, git@github.com:a/b.git",
      links: [{ href: "mailto:me@site.dev" }, { href: "tel:+94768701148" }],
    }),
    []
  );
});

test("each image without a description is flagged, and so is the featured image", () => {
  assert.deepEqual(
    found({ images: [{ src: "/a.png", alt: " " }, { src: "/b.png", alt: "" }], hasCover: true }).map((finding) => finding.place),
    [{ field: "content", src: "/a.png" }, { field: "content", src: "/b.png" }, { field: "coverAlt" }]
  );
  assert.deepEqual(found({ hasCover: true, texts: { coverAlt: "A desk" } }), []);
});

test("overlap: a close title or repeated text, not an unrelated post", () => {
  const earlier = [
    { title: "A guide to Next.js caching", text: "Something else entirely about pages that are kept.", url: "/updates/caching" },
    { title: "Postgres indexes", text: "An index is a sorted copy of some columns that the planner can walk.", url: "/updates/indexes" },
    { title: "Gardening", text: "Tomatoes want sun and water every single day of summer.", url: "/updates/garden" },
  ];
  const findings = found({ texts: { title: "Next.js caching explained" }, content: "As I said, an index is a sorted copy of some columns that the planner can walk." }, { earlier });
  assert.deepEqual(findings.map((finding) => finding.relatedUrl), ["/updates/caching", "/updates/indexes"]);
});

test("linksToFetch resolves, removes repeats and leaves out private, admin and non-web links", () => {
  const links = ["https://a.dev/x#one", "https://a.dev/x#two", "/updates/y", "#top", "mailto:a@b.dev", "http://localhost:1/", "/admin"].map((href) => ({ href }));
  assert.deepEqual(linksToFetch(post({ links }), rules), [
    { href: "https://a.dev/x#one", url: "https://a.dev/x" },
    { href: "/updates/y", url: "https://site.dev/updates/y" },
  ]);
});

test("a long run of one character is scanned quickly", () => {
  const started = performance.now();
  for (const char of ["a", "0", ".", "-", "a.", "+1 "]) found({ content: char.repeat(100_000) });
  assert.ok(performance.now() - started < 5_000);
});
