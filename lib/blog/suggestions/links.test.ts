import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiProvider } from "@sahan-sac/ai-core/providers";

import { rankWorks, suggestPostLinks } from "./links";

const work = (slug: string, title: string, description = "") => ({ id: slug, slug, title, tagline: "", description, category: "Web", tech: [] as string[] });

test("rankWorks keeps only Works that mention a word, a title match first", () => {
  const works = [work("a", "Hotel site", "Uses caching"), work("b", "Caching layer"), work("c", "Garden")];
  assert.deepEqual(rankWorks(works, ["caching"]).map((each) => each.slug), ["b", "a"]);
});

function setup(links: Array<{ id: string; phrase: string }>) {
  const searched: unknown[] = [];
  const prompts: string[] = [];
  const provider: AiProvider = {
    name: "fake",
    generate: async (prompt) => {
      prompts.push(prompt.system + prompt.user);
      return { ok: true, text: JSON.stringify({ links }) };
    },
  };
  const deps = {
    repos: {
      posts: {
        searchPublished: async (...args: unknown[]) => {
          searched.push(args);
          return [{ id: "p", slug: "edge-cache", title: "Edge cache", excerpt: null, autoExcerpt: "About it" }];
        },
      },
      projects: { listPublished: async () => [work("cache-tool", "Cache tool")] as never },
    },
    ai: { providers: [provider] },
  };
  return { deps, searched, prompts };
}

test("addresses come from the rows found, and an invented page is dropped", async () => {
  const { deps, searched, prompts } = setup([
    { id: "work-2", phrase: "cache tool" },
    { id: "/admin", phrase: "edge" },
    { id: "post-1", phrase: "the edge" },
  ]);
  const result = await suggestPostLinks({ postId: "self", title: "Cache", html: "<p>A cache tool at the edge</p>" }, deps);
  assert.deepEqual(result, {
    ok: true,
    links: [
      { id: "work-2", kind: "work", title: "Cache tool", phrase: "cache tool", href: "/works/cache-tool" },
      { id: "post-1", kind: "post", title: "Edge cache", phrase: "the edge", href: "/updates/edge-cache" },
    ],
  });
  assert.equal((searched[0] as unknown[])[2], "self");
  assert.doesNotMatch(prompts[0]!, /\/works\/|\/updates\//);
});

test("a page the post already links to is not offered", async () => {
  const { deps, prompts } = setup([]);
  await suggestPostLinks({ title: "Cache", html: '<p>A cache <a href="/updates/edge-cache">note</a> on tools</p>' }, deps);
  assert.doesNotMatch(prompts[0]!, /Edge cache/);
  assert.match(prompts[0]!, /Cache tool/);
});
