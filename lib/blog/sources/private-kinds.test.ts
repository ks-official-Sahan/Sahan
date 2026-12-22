import assert from "node:assert/strict";
import { test } from "node:test";

import type { PrivateSourceKind } from "@sahan-sac/blog-kit/sources";

import { previewSources, type SourceDeps } from "./core";
import { withPrivateReaders, type PrivateReaderDeps } from "./private-kinds";

const NOW = Date.parse("2026-12-23T00:00:00Z");
const developer = { id: "dev", email: "dev@example.com", role: "DEVELOPER" };

const repo = { id: 1, name: "till", url: "https://github.com/sahan/till", description: "Mail plantedmail@x.com", language: "Go", topics: ["sales"], isPrivate: true, plantedField: "plantedreadme" };
const work = {
  id: "w1", slug: "planted-slug", title: "Till", tagline: "Fast sales", description: "See https://plantedlink.com", role: "Lead", organization: "Shop", organizationUrl: "https://plantedorg.com",
  category: "Web", status: "Live", platforms: ["Web"], tech: ["Next.js"], links: [{ kind: "live", url: "https://plantedlive.com" }], year: "2025", published: false,
};
const post = {
  id: "p1", slug: "planted-slug", title: "Draft", excerpt: "Short", contentHtml: "<p>Body</p><pre><code>plantedcode</code></pre>", status: "DRAFT", publishAt: null, noindex: false, seoDescription: "plantedseo",
};
const lead = {
  id: "l1", name: "Kamal Plantedname", email: "kp@plantedcompany.com", phone: "0771234567", topic: "New site", message: "Kamal from Plantedcompany here, call 0771234567 or kp@plantedcompany.com.",
  notes: "Spoke to Plantedname, wants a shop.", source: "contact-form", status: "NEW", pagePath: "/plantedpage",
};

function reader(over: { leads?: object[]; works?: object[]; posts?: object[]; repos?: object[] } = {}): SourceDeps {
  const deps = {
    repos: {
      projects: { listForAdmin: async () => over.works ?? [work], findMany: async () => over.works ?? [work] },
      posts: { adminPage: async () => ({ rows: over.posts ?? [post], total: 1 }), findMany: async () => over.posts ?? [post] },
      inquiries: { listRecent: async () => over.leads ?? [lead], findMany: async () => over.leads ?? [lead] },
      users: { findRef: async (id: string) => ({ id, role: "DEVELOPER", disabledAt: id === "off" ? new Date() : null }) },
    },
    github: async () => ({ repos: over.repos ?? [repo] }),
    now: () => NOW,
  } as unknown as PrivateReaderDeps;
  return withPrivateReaders({ list: async () => [], read: async () => [] }, deps);
}

const CASES: Array<[PrivateSourceKind, string, string]> = [
  ["privateRepository", "1", "sales"],
  ["unpublishedWork", "w1", "Fast sales"],
  ["unpublishedPost", "p1", "Body"],
  ["lead", "l1", "New site"],
  ["adminNote", "l1", "wants a shop"],
];

for (const [kind, id, kept] of CASES) {
  test(`${kind}: no planted private field comes out`, async () => {
    const preview = await previewSources([{ kind, id }], developer, reader(), { includePrivate: true });
    assert.equal(preview.items.length, 1);
    assert.ok(preview.text.includes(kept), preview.text);
    assert.doesNotMatch(preview.text, /planted|https?:|github\.com|@|0771234567|kamal/i);
    assert.equal("watch" in preview.items[0], false);
  });
}

test("a lead is listed without the person's name", async () => {
  const options = [...(await reader({ leads: [{ ...lead, topic: "Site for Plantedname" }] }).list("lead")), ...(await reader().list("adminNote"))];
  assert.equal(options.length, 2);
  assert.doesNotMatch(JSON.stringify(options), /planted|kamal/i);
});

test("an item that does not qualify is not read", async () => {
  const read = async (kind: PrivateSourceKind, id: string, deps: SourceDeps) => (await deps.read(kind, [id])).length;
  assert.equal(await read("lead", "l1", reader({ leads: [{ ...lead, source: "privacy-request" }] })), 0);
  assert.equal(await read("adminNote", "l1", reader({ leads: [{ ...lead, source: "privacy-request" }] })), 0);
  assert.equal(await read("lead", "l1", reader({ leads: [{ ...lead, status: "SPAM" }] })), 0);
  assert.equal(await read("adminNote", "l1", reader({ leads: [{ ...lead, notes: " " }] })), 0);
  assert.equal(await read("unpublishedWork", "w1", reader({ works: [{ ...work, published: true }] })), 0);
  assert.equal(await read("unpublishedPost", "p1", reader({ posts: [{ ...post, status: "PUBLISHED" }] })), 0);
  assert.equal(await read("privateRepository", "1", reader({ repos: [{ ...repo, isPrivate: false }] })), 0);
});

test("a disabled developer is not a developer", async () => {
  assert.equal(await reader().isDeveloper?.("dev"), true);
  assert.equal(await reader().isDeveloper?.("off"), false);
});
