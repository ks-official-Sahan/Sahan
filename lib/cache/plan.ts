// The invalidation matrix of docs/plan/admin-cms-adr.md section 5.4 as pure
// functions. Server Actions and Route Handlers build a plan here and pass it
// to invalidate() (lib/cache/invalidate.ts).

import { PAGE_SLUGS, TAGS, staticTags, type CollectionName, type PageSlug } from "./tags";

export type PathEntry = string | { path: string; type: "page" | "layout" };

export interface InvalidationPlan {
  tags: string[];
  paths: PathEntry[];
}

/** Public routes each page slug feeds. `site` is in the menu, footer and profile data of every page, and in the text files about the owner. */
export const PAGE_PATHS: Record<PageSlug, PathEntry[]> = {
  home: ["/"],
  about: ["/about"],
  works: ["/works"],
  updates: ["/updates"],
  contact: ["/contact"],
  // The feedback wording is also the section on these three pages.
  feedback: ["/feedback", "/", "/about", "/works"],
  cv: ["/cv"],
  "privacy-request": ["/privacy/request"],
  site: [{ path: "/", type: "layout" }, "/llms.txt", "/md", "/humans.txt"],
};

/**
 * The sitemap index (app/sitemap.xml/route.ts) and every sitemap file under
 * /sitemaps (app/sitemaps/sitemap.ts, ids from generateSitemaps), so a change
 * refreshes the files themselves, not only the index that lists them.
 */
export const SITEMAP_PATHS: PathEntry[] = ["/sitemap.xml", { path: "/sitemaps", type: "layout" }];

const unique = <T>(items: T[]): T[] => [...new Set(items)];

/** One plan for several changes (bulk actions): each tag and path once. */
export function mergePlans(plans: InvalidationPlan[]): InvalidationPlan {
  const paths = new Map<string, PathEntry>();
  for (const entry of plans.flatMap((plan) => plan.paths)) {
    paths.set(typeof entry === "string" ? entry : `${entry.type}:${entry.path}`, entry);
  }
  return { tags: unique(plans.flatMap((plan) => plan.tags)), paths: [...paths.values()] };
}

/** Publish or restore a section of a page. `consumers` comes from the registry. */
export function forContentPublish(
  page: PageSlug,
  options: { consumers?: readonly string[]; section?: string } = {}
): InvalidationPlan {
  const tags = [TAGS.page(page), TAGS.chatbotKnowledge];
  if (page === "site") tags.push(TAGS.siteConfig);

  const paths: PathEntry[] = page === "site" ? [...PAGE_PATHS.site] : [...(options.consumers ?? PAGE_PATHS[page])];
  paths.push(`/api/content/v1/pages/${page}`);
  if (page === "site" && options.section === "seo") paths.push(...SITEMAP_PATHS);
  // llms-txt.ts's generateLlmsTxt() reads the About page's hero/bento sections
  // for its "## Author" bio line — publishing either revalidates /llms.txt too,
  // and /md, the home page's Markdown twin built from the same function.
  if (page === "about" && (options.section === "hero" || options.section === "bento")) {
    paths.push("/llms.txt", "/md");
  }

  return { tags: unique(tags), paths: unique(paths) };
}

/** Any change to what the site shows of Feedback: /feedback and the section on home, about and works. */
export function forFeedback(): InvalidationPlan {
  return { tags: [TAGS.feedback, TAGS.chatbotKnowledge], paths: ["/", "/about", "/works", "/feedback"] };
}

/** Create, update, delete, reorder or publish-toggle in a works collection. */
export function forCollection(name: CollectionName): InvalidationPlan {
  const paths: string[] = ["/", "/about", "/works"];
  // app/(site)/cv reads every collection except services.
  if (name !== "services") paths.push("/cv");
  // Experience affects about and home team/timeline
  if (name === "experience") paths.push("/about");
  paths.push(`/api/content/v1/${name}`);
  if (name === "services") paths.push("/api/content/v1/services");
  if (name === "skills") paths.push("/api/content/v1/skills");
  // Projects affect home featured works and works page
  if (name === "projects") {
    // Already included: "/", "/about", "/works"
  }
  // llms-txt.ts's generateLlmsTxt() reads getProjects()/getExperience() for its
  // "Featured projects" and "Current role" sections — those two collections
  // feed the file directly. services/skills do not, so they stay off this list.
  if (name === "projects" || name === "experience") paths.push("/llms.txt", "/md");
  return {
    tags: [TAGS.collection(name), TAGS.chatbotKnowledge],
    paths: [...new Set(paths)],
  };
}

/** Publish, unpublish, edit or delete one post. */
export function forPost(slug: string): InvalidationPlan {
  return {
    tags: [TAGS.blogList, TAGS.blogPost(slug), TAGS.blogTaxonomy, TAGS.chatbotKnowledge],
    // llms.txt's "Recent updates" section is built from the same bounded
    // indexable-post read as /rss.xml, so a post change revalidates it too
    // (lib/seo/llms-txt.ts, app/llms.txt/route.ts).
    paths: ["/updates", `/updates/${slug}`, "/api/content/v1/posts", `/api/content/v1/posts/${slug}`, `/md/updates/${slug}`, ...SITEMAP_PATHS, "/rss.xml", "/llms.txt", "/md"],
  };
}

/** Bulk post changes and the scheduled-publish tick: the list, not one post. */
export function forPostList(): InvalidationPlan {
  return {
    tags: [TAGS.blogList, TAGS.blogTaxonomy, TAGS.chatbotKnowledge],
    paths: ["/updates", "/api/content/v1/posts", ...SITEMAP_PATHS, "/rss.xml", "/llms.txt", "/md"],
  };
}

/** Save operational settings that the public layout reads. */
export function forSettings(): InvalidationPlan {
  return {
    tags: [TAGS.settingsPublic],
    paths: [{ path: "/", type: "layout" }, "/api/content/v1/posts"],
  };
}

/** A provider switched on or off: the public layout decides whether the chat widget shows, so it is revalidated. */
export function forAiAvailability(): InvalidationPlan {
  return { tags: [TAGS.aiAvailability], paths: [{ path: "/", type: "layout" }] };
}

/** Chatbot training entries changed. */
export function forTraining(): InvalidationPlan {
  return { tags: [TAGS.chatbotKnowledge], paths: [] };
}

/** The "clear cache" button: every slug-independent tag and the whole public layout. */
export function forCacheClear(): InvalidationPlan {
  return {
    tags: staticTags(),
    paths: [{ path: "/", type: "layout" }],
  };
}

export { PAGE_SLUGS };
