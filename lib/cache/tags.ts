// Cache tag scheme (docs/plan/admin-cms-adr.md, section 5.3). Pure: no Next
// import, so the tags can be tested and reused by the invalidation plans.

export const PAGE_SLUGS = ["home", "about", "works", "updates", "contact", "feedback", "cv", "privacy-request", "site"] as const;
export type PageSlug = (typeof PAGE_SLUGS)[number];

export const COLLECTIONS = ["projects", "experience", "services", "skills"] as const;
export type CollectionName = (typeof COLLECTIONS)[number];

export function isPageSlug(value: string): value is PageSlug {
  return (PAGE_SLUGS as readonly string[]).includes(value);
}

const POST_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Post slugs end up inside cache tags and paths, so they are strictly limited. */
export function isValidPostSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= 96 && POST_SLUG.test(slug);
}

export const TAGS = {
  /** Coarse tag on every CMS read. */
  cms: "cms",
  page: (slug: PageSlug) => `cms:page:${slug}`,
  collection: (name: CollectionName) => `collection:${name}`,
  blogList: "blog:list",
  blogPost: (slug: string) => {
    if (!isValidPostSlug(slug)) throw new Error("Invalid post slug for a cache tag");
    return `blog:post:${slug}`;
  },
  blogTaxonomy: "blog:taxonomy",
  siteConfig: "site:config",
  settingsPublic: "settings:public",
  /** Every setting read (getSetting, getAllSettings); each key also has settings:<key>. */
  settings: "settings",
  chatbotKnowledge: "chatbot:knowledge",
  /** Whether the public chat widget shows (lib/ai/chat-widget). Saving a provider switch expires it. */
  aiAvailability: "ai:availability",
  /** The owner's GitHub data behind /api/github/v1 (lib/github-feed). */
  githubFeed: "github:feed",
  /** The owner's npm packages (lib/npm). */
  npmPackages: "npm:packages",
  /** Approved Feedback on the home page and /feedback (lib/feedback/public). */
  feedback: "feedback:public",
  /** Saved copies of Feedback invites, read while the database rests (lib/feedback/invites). */
  feedbackInvites: "feedback:invites",
  /** Copies that are only right within one stretch of saving the database (lib/neon). Purged when it ends. */
  neonRest: "neon:rest",
  /** The Monitors and the next scheduled post, as the saving checks know them (lib/monitoring/quiet). */
  monitors: "monitors",
  /** API client rows behind the machine feeds (lib/api-clients). */
  apiClients: "api:clients",
  /** Media rows behind /media links (app/media). */
  mediaLinks: "media:links",
} as const;

/** Every tag that does not depend on a post slug. "Clear cache" expires these. */
export function staticTags(): string[] {
  return [
    TAGS.cms,
    ...PAGE_SLUGS.map((slug) => TAGS.page(slug)),
    ...COLLECTIONS.map((name) => TAGS.collection(name)),
    TAGS.blogList,
    TAGS.blogTaxonomy,
    TAGS.siteConfig,
    TAGS.settingsPublic,
    TAGS.settings,
    TAGS.chatbotKnowledge,
    TAGS.aiAvailability,
    TAGS.githubFeed,
    TAGS.npmPackages,
    TAGS.feedback,
    TAGS.neonRest,
    TAGS.monitors,
    TAGS.apiClients,
    TAGS.mediaLinks,
  ];
}
