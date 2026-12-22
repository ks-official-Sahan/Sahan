import { adminNoteText, leadText, privateRepositoryText, redactPrivate, unpublishedPostText, unpublishedWorkText, type RedactOptions, type SourceWatch } from "@sahan-sac/blog-kit/redact";
import { isPrivateSourceKind, type PostSourceKind, type PrivateSourceKind, type SourceOption } from "@sahan-sac/blog-kit/sources";

import { SUPER_ROLE } from "@/lib/auth/kit-config";
import { dropImagePrompts } from "@/lib/blog/render";
import { extractText } from "@/lib/cms/rich-text";
import type { InquiryRow } from "@/lib/data/inquiries";
import type { Repos } from "@/lib/data/repos";
import type { GitHubSnapshot } from "@/lib/github-feed/types";

import type { SourceDeps, SourceItem } from "./core";
import { isPublicPost } from "./readers";

// Reads the private kinds of Post source, for a developer only (core.ts gates
// every call). Each item takes only its approved fields, and carries the filter
// for its text and what its name and links look like, for the output check.

export interface PrivateReaderDeps {
  repos: {
    projects: Pick<Repos["projects"], "listForAdmin" | "findMany">;
    posts: Pick<Repos["posts"], "adminPage" | "findMany">;
    inquiries: Pick<Repos["inquiries"], "listRecent" | "findMany">;
    users: Pick<Repos["users"], "findRef">;
  };
  github(): Promise<GitHubSnapshot>;
  now(): number;
}

interface PrivateReader {
  list(): Promise<Array<{ id: string; label: string }>>;
  read(ids: string[]): Promise<Array<Required<SourceItem>>>;
}

// shortcut: the picker offers the newest 200 of a kind, page it when a developer needs an older one.
const OFFERED = 200;

const CODE_ELEMENTS = /<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi;

const item = (id: string, label: string, text: string, watch: SourceWatch, options?: RedactOptions): Required<SourceItem> => ({
  id,
  label,
  text,
  watch,
  redact: (value) => redactPrivate(value, options),
});

const personOf = ({ name, email, phone }: InquiryRow) => ({ name, email, phone });
const watchPerson = ({ name, email, phone }: InquiryRow): SourceWatch => ({ names: [name, email, phone ?? ""].filter((value) => value.trim()), links: [] });

/** A privacy request is about someone's own data, so it is never writing material. */
const isLead = (row: Pick<InquiryRow, "source" | "status">) => row.source !== "privacy-request" && row.status !== "SPAM";

const leadLabel = (row: InquiryRow) => redactPrivate(row.topic?.trim() || "No topic", { person: personOf(row), people: true });

export function withPrivateReaders(publicDeps: SourceDeps, deps: PrivateReaderDeps): SourceDeps {
  const inquiries = (qualifies: (row: InquiryRow) => boolean, labelled: (row: InquiryRow) => string, textOf: (row: InquiryRow) => string): PrivateReader => ({
    async list() {
      return (await deps.repos.inquiries.listRecent(OFFERED)).filter((row) => isLead(row) && qualifies(row)).map((row) => ({ id: row.id, label: labelled(row) }));
    },
    async read(ids) {
      return (await deps.repos.inquiries.findMany(ids))
        .filter((row) => isLead(row) && qualifies(row))
        .map((row) => item(row.id, labelled(row), textOf(row), watchPerson(row), { person: personOf(row), people: true }));
    },
  });

  // Not provably public counts as private, whatever the GitHub feed shows.
  const privateRepositories = async () => (await deps.github()).repos.filter((repo) => repo.isPrivate !== false);

  const readers: Record<PrivateSourceKind, PrivateReader> = {
    privateRepository: {
      async list() {
        return (await privateRepositories()).map((repo) => ({ id: String(repo.id), label: repo.name }));
      },
      async read(ids) {
        const wanted = new Set(ids);
        return (await privateRepositories())
          .filter((repo) => wanted.has(String(repo.id)))
          .map((repo) =>
            item(
              String(repo.id),
              repo.name,
              privateRepositoryText({ name: repo.name, description: repo.description, languages: repo.language ? [repo.language] : [], topics: repo.topics }),
              { names: [repo.name], links: [repo.url, repo.url.replace(/^https?:\/\/[^/]+\//, "")] },
            ),
          );
      },
    },

    unpublishedWork: {
      async list() {
        return (await deps.repos.projects.listForAdmin()).filter((row) => !row.published).map((row) => ({ id: row.id, label: row.title }));
      },
      async read(ids) {
        return (await deps.repos.projects.findMany(ids))
          .filter((row) => !row.published)
          .map((row) =>
            item(row.id, row.title, unpublishedWorkText(row), {
              names: [row.title],
              links: [`/works/${row.slug}`, ...(row.organizationUrl ? [row.organizationUrl] : []), ...(JSON.stringify(row.links ?? null).match(/https?:\/\/[^"\\\s]+/g) ?? [])],
            }),
          );
      },
    },

    unpublishedPost: {
      async list() {
        const { rows } = await deps.repos.posts.adminPage({ skip: 0, take: OFFERED });
        // The list has no noindex field: a post that is public but not listed is still read as unpublished below.
        return rows.filter((row) => !isPublicPost({ ...row, noindex: false }, deps.now())).map((row) => ({ id: row.id, label: row.title }));
      },
      async read(ids) {
        return (await deps.repos.posts.findMany(ids))
          .filter((row) => !isPublicPost(row, deps.now()))
          .map((row) =>
            item(
              row.id,
              row.title,
              unpublishedPostText({
                title: row.title,
                excerpt: row.excerpt,
                text: extractText(dropImagePrompts(row.contentHtml).replace(CODE_ELEMENTS, " [code removed] ")),
              }),
              { names: [row.title], links: [`/updates/${row.slug}`] },
            ),
          );
      },
    },

    lead: inquiries(() => true, leadLabel, leadText),

    // The private notes an admin keeps on a lead: the only free text notes about people in the panel.
    adminNote: inquiries(
      (row) => Boolean(row.notes?.trim()),
      (row) => `Note on: ${leadLabel(row)}`,
      (row) => adminNoteText({ notes: row.notes ?? "" }),
    ),
  };

  return {
    ...publicDeps,
    async list(kind: PostSourceKind): Promise<SourceOption[]> {
      return isPrivateSourceKind(kind) ? (await readers[kind].list()).map((option) => ({ kind, ...option })) : publicDeps.list(kind);
    },
    async read(kind, ids) {
      return isPrivateSourceKind(kind) ? readers[kind].read([...ids]) : publicDeps.read(kind, ids);
    },
    async isDeveloper(userId) {
      const user = await deps.repos.users.findRef(userId);
      return user?.role === SUPER_ROLE && user.disabledAt === null;
    },
  };
}
