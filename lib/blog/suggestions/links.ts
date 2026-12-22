import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import { linkableText, linkPhrase } from "@sahan-sac/blog-kit/suggestion-html";
import { searchWords, suggestLinks, type LinkCandidate } from "@sahan-sac/blog-kit/suggestions";

import type { ProjectRecord } from "@/lib/data/collections";
import type { Repos } from "@/lib/data/repos";

// Links to our own pages for the post being written. Text search finds the
// pages, the AI only ranks them and picks the words, and the address always
// comes from the row the search returned.

const PER_KIND = 8;

export interface LinkSuggestion {
  id: string;
  kind: "post" | "work";
  title: string;
  phrase: string;
  href: string;
}

type SearchedWork = Pick<ProjectRecord, "id" | "slug" | "title" | "tagline" | "description" | "category" | "tech">;

/** Published Works that mention any of `words`, best match first; a word in the title counts three times. */
export function rankWorks<T extends SearchedWork>(works: readonly T[], words: readonly string[], take = PER_KIND): T[] {
  const tokens = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  return works
    .map((work) => {
      const title = tokens(work.title);
      const rest = tokens([work.tagline, work.description, work.category, ...work.tech].join(" "));
      return { work, score: words.reduce((sum, word) => sum + (title.has(word) ? 3 : 0) + (rest.has(word) ? 1 : 0), 0) };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, take)
    .map(({ work }) => work);
}

export async function suggestPostLinks(
  input: { postId?: string; title: string; html: string },
  deps: { repos: { posts: Pick<Repos["posts"], "searchPublished">; projects: Pick<Repos["projects"], "listPublished"> }; ai: BlogAiDeps; signal?: AbortSignal }
): Promise<{ ok: true; links: LinkSuggestion[] } | { ok: false; error: string }> {
  const contentText = linkableText(input.html);
  const words = searchWords(input.title, contentText);
  if (words.length === 0) return { ok: true, links: [] };

  const [posts, works] = await Promise.all([deps.repos.posts.searchPublished(words, PER_KIND, input.postId), deps.repos.projects.listPublished()]);
  const pages = new Map<string, LinkCandidate & Pick<LinkSuggestion, "kind" | "href">>();
  const add = (kind: "post" | "work", title: string, summary: string, href: string) => {
    // Already linked, on this site's address or by path.
    if (input.html.includes(`${href}"`)) return;
    const id = `${kind}-${pages.size + 1}`;
    pages.set(id, { id, kind, title, summary, href });
  };
  for (const post of posts) add("post", post.title, post.excerpt || post.autoExcerpt, `/updates/${post.slug}`);
  for (const work of rankWorks(works, words)) add("work", work.title, work.tagline || work.description, `/works/${work.slug}`);

  const candidates = [...pages.values()].map(({ id, title, summary }) => ({ id, title, summary }));
  const picked = await suggestLinks({ contentText, candidates }, deps.ai, { signal: deps.signal });
  if (!picked.ok) return picked;
  return {
    ok: true,
    links: picked.links.flatMap(({ id, phrase }) => {
      const page = pages.get(id);
      // Offer only what accepting can apply.
      if (!page || linkPhrase(input.html, phrase, page.href) === null) return [];
      return [{ id, kind: page.kind, title: page.title, phrase, href: page.href }];
    }),
  };
}
