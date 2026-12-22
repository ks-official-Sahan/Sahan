import "server-only";

import {
  earlierPostText,
  experienceText,
  feedbackText,
  packageText,
  repositoryText,
  serviceText,
  skillText,
  workText,
  type PostSourceKind,
  type PublicSourceKind,
  type SourceOption,
} from "@sahan-sac/blog-kit/sources";

import { resolveLinks } from "@/contents/projects";
import { dropImagePrompts } from "@/lib/blog/render";
import { isDue } from "@/lib/blog/visibility";
import { extractText } from "@/lib/cms/rich-text";
import { experienceSchema } from "@/lib/collections/experience";
import { projectSchema } from "@/lib/collections/projects";
import { serviceGroupSchema } from "@/lib/collections/services";
import { skillGroupSchema } from "@/lib/collections/skills";
import { repos } from "@/lib/data";
import type { PostRow } from "@/lib/data/posts";
import type { Repos } from "@/lib/data/repos";
import { FEEDBACK_PAGE_LIMIT } from "@/lib/feedback/public";
import { getGitHubSnapshot } from "@/lib/github-feed/source";
import type { GitHubSnapshot } from "@/lib/github-feed/types";
import { isRepoShown } from "@/lib/github-feed/view";
import { log } from "@/lib/log";
import { getNpmSnapshot } from "@/lib/npm/source";
import { choosePackages, npmUrl, type NpmSnapshot } from "@/lib/npm/view";
import type { GitHubFeedSetting, PackageChoice } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";

import type { SourceDeps } from "./core";

// Reads Post sources from live data. Each kind has one query, and that query
// decides what is public: an id that does not come out of it is not a source,
// whatever the request called it. The database is read directly, not through the
// public pages' cache, so an item unpublished a moment ago is already gone.

export interface ReaderDeps {
  repos: {
    projects: Pick<Repos["projects"], "listPublished">;
    experiences: Pick<Repos["experiences"], "listPublished">;
    skillGroups: Pick<Repos["skillGroups"], "listPublished">;
    serviceGroups: Pick<Repos["serviceGroups"], "listPublished">;
    posts: Pick<Repos["posts"], "listPublishedPage" | "findMany">;
    feedback: Pick<Repos["feedback"], "listPublic">;
  };
  github(): Promise<GitHubSnapshot>;
  githubSettings(): Promise<GitHubFeedSetting>;
  npm(): Promise<NpmSnapshot>;
  npmSettings(): Promise<PackageChoice>;
  now(): number;
}

interface Item {
  id: string;
  label: string;
  detail?: string;
  /** Its public page or address, when it has one. */
  url?: string;
  text: string;
}

interface Reader {
  list(): Promise<Array<Omit<Item, "text">>>;
  read(ids: readonly string[]): Promise<Item[]>;
}

/** A small collection: its list already carries the texts. */
interface WholeReader extends Reader {
  list(): Promise<Item[]>;
}

// shortcut: the picker offers the newest 200 posts, page it when the blog nears that.
const POSTS_OFFERED = 200;
const DETAIL_LENGTH = 80;

/**
 * Published, due and not noindex. A noindex post can be opened by its link, but
 * its author kept it out of every list and search, so writing about it in a new
 * post would announce it. It counts as unpublished here.
 */
export function isPublicPost(post: Pick<PostRow, "status" | "publishAt" | "noindex">, now: number): boolean {
  if (post.noindex) return false;
  if (post.status === "PUBLISHED") return isDue(post, now);
  return post.status === "SCHEDULED" && post.publishAt !== null && isDue(post, now);
}

/** The reader of a small collection: the same query lists and reads. */
function whole(load: () => Promise<Item[]>): WholeReader {
  return {
    list: load,
    async read(ids) {
      const wanted = new Set(ids);
      return (await load()).filter((item) => wanted.has(item.id));
    },
  };
}

/** Rows the public site would show: one its own schema refuses is left out there too. */
const valid = <T>(schema: { safeParse(row: unknown): { success: true; data: T } | { success: false } }, rows: readonly unknown[]): T[] =>
  rows.flatMap((row) => {
    const parsed = schema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });

/** The one public query per kind. The chatbot's Knowledge reads the same ones (lib/chatbot/knowledge/originals.ts). */
export function publicReaders(deps: ReaderDeps): Record<Exclude<PublicSourceKind, "post">, WholeReader> & { post: Reader } {
  return {
    work: whole(async () => {
      const rows = await deps.repos.projects.listPublished();
      return valid(projectSchema, rows.map((row) => ({ ...row, links: row.links || [], image: row.image || null }))).map((row) => ({
        id: row.id,
        label: row.title,
        detail: row.tagline,
        url: `/works/${row.slug}`,
        // The public page never links to an address its health check found down.
        text: workText({ ...row, path: `/works/${row.slug}`, links: resolveLinks(row).filter((link) => !link.down) }),
      }));
    }),

    experience: whole(async () =>
      valid(experienceSchema, await deps.repos.experiences.listPublished()).map((row) => ({
        id: row.id,
        label: `${row.role} at ${row.company}`,
        detail: row.period,
        text: experienceText(row),
      })),
    ),

    skill: whole(async () =>
      valid(skillGroupSchema, await deps.repos.skillGroups.listPublished()).flatMap((group) =>
        group.skills.map((skill) => ({ id: skill.id, label: skill.name, detail: group.label, text: skillText({ name: skill.name, type: skill.type, group: group.label }) })),
      ),
    ),

    service: whole(async () =>
      valid(serviceGroupSchema, await deps.repos.serviceGroups.listPublished()).flatMap((group) =>
        group.services.map((service) => ({
          id: service.id,
          label: service.name,
          detail: group.name,
          text: serviceText({ name: service.name, group: group.name, description: service.description, done: service.done }),
        })),
      ),
    ),

    // Private stays private even when the owner shows it in the GitHub feed.
    repository: whole(async () => {
      const [snapshot, settings] = await Promise.all([deps.github(), deps.githubSettings()]);
      return snapshot.repos
        .filter((repo) => repo.isPrivate === false && isRepoShown(repo, settings))
        .map((repo) => ({
          id: String(repo.id),
          label: repo.name,
          detail: repo.description ?? undefined,
          url: repo.url,
          text: repositoryText({ name: repo.name, description: repo.description, languages: repo.language ? [repo.language] : [], topics: repo.topics, url: repo.url }),
        }));
    }),

    package: whole(async () => {
      const [snapshot, choice] = await Promise.all([deps.npm(), deps.npmSettings()]);
      return choosePackages(snapshot.packages, choice).map((pkg) => ({
        id: pkg.name,
        label: pkg.name,
        detail: pkg.description ?? undefined,
        url: npmUrl(pkg.name),
        text: packageText({ name: pkg.name, version: pkg.version, description: pkg.description, url: npmUrl(pkg.name) }),
      }));
    }),

    post: {
      // Summaries only: no body is read to show the picker.
      async list() {
        const rows = await deps.repos.posts.listPublishedPage(POSTS_OFFERED, undefined, true, new Date(deps.now()));
        return rows.map((row) => ({ id: row.id, label: row.title, detail: row.topic }));
      },
      async read(ids) {
        const rows = await deps.repos.posts.findMany([...ids]);
        return rows
          .filter((row) => isPublicPost(row, deps.now()))
          .map((row) => ({
            id: row.id,
            label: row.title,
            text: earlierPostText({
              title: row.title,
              excerpt: row.excerpt || row.autoExcerpt,
              text: extractText(dropImagePrompts(row.contentHtml)),
              path: `/updates/${row.slug}`,
            }),
          }));
      },
    },

    // listPublic selects approved Feedback without the email.
    feedback: whole(async () =>
      (await deps.repos.feedback.listPublic(FEEDBACK_PAGE_LIMIT)).map((row) => ({
        id: row.id,
        label: row.name,
        detail: row.message,
        text: feedbackText({ name: row.name, role: row.roleLine, message: row.message }),
      })),
    ),
  };
}

export function sourceReaders(deps: ReaderDeps): SourceDeps {
  const readers: Record<PublicSourceKind, Reader> = publicReaders(deps);
  const readerOf = (kind: PostSourceKind): Reader | undefined => (Object.hasOwn(readers, kind) ? readers[kind as PublicSourceKind] : undefined);

  return {
    async list(kind) {
      const rows = (await readerOf(kind)?.list()) ?? [];
      return rows.map(({ id, label, detail }): SourceOption => ({ kind, id, label, ...(detail ? { detail: shorten(detail) } : {}) }));
    },
    async read(kind, ids) {
      const rows = (await readerOf(kind)?.read(ids)) ?? [];
      return rows.map(({ id, label, text }) => ({ id, label, text }));
    },
    onError(kind, error) {
      // The name only: a database error message can quote the row it failed on.
      log.warn("post sources could not be read", { kind, error: error instanceof Error ? error.name : "unknown" });
    },
  };
}

function shorten(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= DETAIL_LENGTH ? flat : `${flat.slice(0, DETAIL_LENGTH - 1).trimEnd()}…`;
}

/** The readers over this app's own data. */
export const realSourceDeps = (): SourceDeps =>
  sourceReaders({
    repos,
    github: getGitHubSnapshot,
    githubSettings: () => getSetting("github.feed"),
    npm: getNpmSnapshot,
    npmSettings: () => getSetting("npm.packages"),
    now: Date.now,
  });
