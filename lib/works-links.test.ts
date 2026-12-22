import { test } from "node:test";
import { strict as assert } from "node:assert";

import { developerPageOf, isWebsiteOnly, primaryLink, Projects, resolveLinks } from "@/contents/projects";

const links = [
  { kind: "website" as const, url: "https://main.test" },
  { kind: "mirror" as const, url: "https://mirror.test" },
  { kind: "website" as const, url: "https://main.test/developer", label: "Developer page" },
];
const health = (up: Record<string, boolean>) =>
  Object.fromEntries(Object.entries(up).map(([url, value]) => [url, { up: value, checkedAt: "t" }]));

test("resolveLinks: never-checked links count as up and keep their order", () => {
  assert.deepEqual(resolveLinks({ links }).map((link) => [link.url, link.down]), [
    ["https://main.test", false],
    ["https://mirror.test", false],
    ["https://main.test/developer", false],
  ]);
});

test("resolveLinks: a down main link hands the lead to a live mirror", () => {
  const resolved = resolveLinks({ links, linkHealth: health({ "https://main.test": false }) });
  assert.deepEqual(resolved.map((link) => link.url), ["https://mirror.test", "https://main.test", "https://main.test/developer"]);
  assert.equal(resolved[1].down, true);
  assert.equal(primaryLink({ links, linkHealth: health({ "https://main.test": false }) } as never)?.url, "https://mirror.test");
});

test("resolveLinks: with main and mirror both down, the first live link is primary", () => {
  const project = { links, linkHealth: health({ "https://main.test": false, "https://mirror.test": false }) };
  assert.equal(resolveLinks(project)[0].url, "https://main.test");
  assert.equal(primaryLink(project as never)?.url, "https://main.test/developer");
});

test("Projects: unique slugs, display order starts with the requested lead projects", () => {
  const slugs = Projects.map((project) => project.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  assert.deepEqual(slugs.slice(0, 7), ["wizzie-words", "reaktu", "hatchy", "lakeview-villa-tangalle", "encyclos", "valorem", "ppa-rcc"]);
  assert.equal(slugs.at(-1), "ascaorigin");
});

test("previewLink: first working site link that allows embedding; never a store or a down link", async () => {
  const { previewLink } = await import("@/contents/projects");
  const at = "2026-12-15T00:00:00Z";
  const links = [
    { kind: "website" as const, url: "https://main.test" },
    { kind: "playstore" as const, url: "https://play.test" },
    { kind: "mirror" as const, url: "https://mirror.test" },
  ];
  assert.equal(previewLink({ links, linkHealth: {} }), undefined, "unknown embed means no preview");
  assert.equal(
    previewLink({ links, linkHealth: { "https://main.test": { up: true, checkedAt: at, embed: false }, "https://mirror.test": { up: true, checkedAt: at, embed: true } } })?.url,
    "https://mirror.test"
  );
  assert.equal(
    previewLink({ links, linkHealth: { "https://main.test": { up: false, checkedAt: at, embed: true }, "https://play.test": { up: true, checkedAt: at, embed: true } } }),
    undefined
  );
  const open = { "https://main.test": { up: true, checkedAt: at, embed: true } };
  assert.equal(previewLink({ links, linkHealth: open })?.url, "https://main.test", "absent switch means on");
  assert.equal(previewLink({ links, linkHealth: open, livePreview: false }), undefined, "switched off means no preview");
});

test("isWebsiteOnly: client sites yes; apps, products and demos no", () => {
  const slugs = new Set(Projects.filter(isWebsiteOnly).map((project) => project.slug));
  for (const slug of ["valorem", "lakeview-villa-tangalle", "green-roamer", "ppa-rcc", "evision-it", "questside"]) assert.ok(slugs.has(slug), slug);
  for (const slug of ["wizzie-words", "encyclos", "d-bone", "weeraman-finance"]) assert.ok(!slugs.has(slug), slug);
});

test("developerPageOf: a Work finds the developer page on its own site, once", () => {
  const page = (slug: string) => developerPageOf(Projects.find((project) => project.slug === slug)!);
  assert.equal(page("evision-it"), "https://www.evision-it.com/en/developer");
  assert.equal(page("questside"), "https://questside.ae/developer");
  assert.equal(page("lakeview-villa-tangalle"), undefined); // already in its links
  assert.equal(page("wizzie-words"), undefined);
});
