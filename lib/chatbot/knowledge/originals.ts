import "server-only";

import { earlierPostText } from "@sahan-sac/blog-kit/sources";
import { profileSection } from "@sahan-sac/chat-kit/knowledge";
import type { PartSection } from "@sahan-sac/chat-kit/parts";

import { isPublicPost, publicReaders } from "@/lib/blog/sources/kinds";
import { resolveSection } from "@/lib/cms/merge";
import { CMS_PAGES, isCmsPage, sectionsOf, type CmsPage, type PageContent } from "@/lib/cms/registry";
import type { KnowledgeKind } from "@/lib/data/knowledge";
import type { Repos } from "@/lib/data/repos";
import type { GitHubSnapshot } from "@/lib/github-feed/types";
import type { NpmSnapshot } from "@/lib/npm/view";
import type { GitHubFeedSetting, PackageChoice } from "@/lib/settings/schema";

import { publishedOwner } from "../site";
import { pageSections } from "./pages";

// Reads what is public now, as approved text. Kinds shared with Post sources use
// their queries and approved fields (lib/blog/sources/kinds.ts); this file adds
// only the owner, page text and Training entries, and shortens posts.

/** GitHub and npm answers with the site's choices, fetched before the transaction so no request waits inside it. */
export interface ExternalData {
  github?: { snapshot: GitHubSnapshot; settings: GitHubFeedSetting };
  npm?: { snapshot: NpmSnapshot; choice: PackageChoice };
}

export interface Original {
  refId: string;
  name: string;
  /** What it belongs to, e.g. a service's group. */
  group?: string;
  sections: PartSection[];
}

export type OriginalRepos = Pick<Repos, "projects" | "experiences" | "skillGroups" | "serviceGroups" | "posts" | "feedback" | "contentBlocks" | "chatTraining">;

/** Where kinds without a page of their own are shown. */
const SHOWN_ON: Partial<Record<KnowledgeKind, string>> = { experience: "/about", skill: "/about", service: "/about", feedback: "/feedback" };

// shortcut: a whole read takes this many; page it when a kind nears that, or the daily check would remove the rest.
const MOST = 1000;

/** The originals of `kind` that are public now, all of them or those in `refIds`. */
export async function publicOriginals(repos: OriginalRepos, kind: KnowledgeKind, refIds: readonly string[] | undefined, external: ExternalData): Promise<Original[]> {
  switch (kind) {
    case "owner": {
      const owner = publishedOwner(await publishedContent(repos, "site"));
      return [{ refId: "site", name: owner.authorFullName, sections: [{ title: `About ${owner.authorFullName}`, text: profileSection(owner), url: "/about", core: true }] }];
    }

    case "page":
      return Promise.all((refIds ? refIds.filter(isCmsPage) : CMS_PAGES).map((page) => pageOriginal(repos, page)));

    case "training": {
      const rows = refIds
        ? (await Promise.all(refIds.map((id) => repos.chatTraining.find(id)))).filter((row) => row !== null)
        : await repos.chatTraining.list({ active: true, limit: MOST, offset: 0 });
      return rows
        .filter((row) => row.isActive)
        .map((row) => ({ refId: row.id, name: row.question, sections: [{ title: row.question, text: `Question: ${row.question}\nAnswer: ${row.answer}` }] }));
    }

    case "post": {
      const now = Date.now();
      const rows = refIds ? (await repos.posts.findMany([...refIds])).filter((row) => isPublicPost(row, now)) : await repos.posts.listPublishedPage(MOST, undefined, true);
      // Title, excerpt and link only: the chatbot points to a post, it does not retell it.
      return rows.map((row) => {
        const url = `/updates/${row.slug}`;
        return { refId: row.id, name: row.title, sections: [{ title: row.title, text: earlierPostText({ title: row.title, excerpt: row.excerpt || row.autoExcerpt, path: url }), url }] };
      });
    }

    default: {
      const readers = publicReaders({
        repos,
        github: async () => needed(external.github).snapshot,
        githubSettings: async () => needed(external.github).settings,
        npm: async () => needed(external.npm).snapshot,
        npmSettings: async () => needed(external.npm).choice,
        now: Date.now,
      });
      const items = refIds ? await readers[kind].read(refIds) : await readers[kind].list();
      return items.map((item) => ({ refId: item.id, name: item.label, group: item.detail, sections: [{ title: item.label, text: item.text, url: item.url ?? SHOWN_ON[kind] }] }));
    }
  }
}

function needed<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Call loadExternal() before syncing this kind.");
  return value;
}

async function publishedContent<P extends CmsPage>(repos: OriginalRepos, page: P): Promise<PageContent<P>> {
  const stored = new Map((await repos.contentBlocks.listPageData(page, ["PUBLISHED"])).map((row) => [row.sectionSlug, row.data]));
  const content = Object.fromEntries(Object.entries(sectionsOf(page)).map(([key, section]) => [key, resolveSection(section.schema, section.defaults(), stored.get(key)).data]));
  return content as PageContent<P>;
}

async function pageOriginal(repos: OriginalRepos, page: CmsPage): Promise<Original> {
  return { refId: page, name: page, sections: pageSections(page, await publishedContent(repos, page)) };
}
