import { ensureUniqueSlug, slugify, SLUG_MAX_LENGTH } from "@sahan-sac/blog-kit/slug";

import type { AuditEvent } from "@/lib/admin/audit";
import { syncPostMediaUsage } from "@/lib/blog/media-ids";
import { auditView, bodyColumns } from "@/lib/blog/post-columns";
import type { BlogTopicRow } from "@/lib/data/blog-topics";
import type { PostRepo } from "@/lib/data/posts";
import type { Repos } from "@/lib/data/repos";
import type { WritingSessionRow } from "@/lib/data/writing";

import type { TopicActor } from "./core";

/** Only what makes a draft: no method here can change a post's status. */
export type DraftTx = Pick<Repos, "media" | "users" | "writing" | "blogTopics" | "audit"> & {
  posts: Pick<PostRepo, "create" | "idBySlug" | "releaseSlug">;
};

export interface DraftDeps {
  withTx<T>(fn: (tx: DraftTx) => Promise<T>): Promise<T>;
  audit(event: AuditEvent, tx: DraftTx): Promise<void>;
}

/** Another request finished the topic first: rolls this draft back. */
class AlreadyFinished extends Error {}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The post body: every section under its heading, in order. */
export const draftContent = (session: Pick<WritingSessionRow, "sections">): string =>
  session.sections.map(({ heading, html }) => `<h2>${escapeHtml(heading)}</h2>\n${html}`).join("\n");

async function freeSlug(topic: BlogTopicRow, posts: DraftTx["posts"]): Promise<string> {
  const base = slugify(topic.title) || "post";
  if (!(await posts.idBySlug(base))) return base;
  // The topic's own id settles it in one more read, however many posts share the title.
  const suffix = topic.id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(-6) || "queue";
  const own = `${base.slice(0, SLUG_MAX_LENGTH - suffix.length - 1).replace(/-+$/, "")}-${suffix}`;
  return (await posts.idBySlug(own)) ? ensureUniqueSlug(own, new Set([own])) : own;
}

/**
 * Turns a finished session into a draft and marks its topic ready, all or
 * nothing. Always a draft with no dates: a person publishes it from the editor.
 * Null when another request already did.
 */
export async function createTopicDraft(topic: BlogTopicRow, session: WritingSessionRow, actor: TopicActor, deps: DraftDeps): Promise<string | null> {
  const content = draftContent(session);
  const columns = bodyColumns(content);
  try {
    return await deps.withTx(async (tx) => {
      // For the schedule: whoever added the topic, if the account still exists.
      const authorId = actor?.id ?? (topic.createdById ? ((await tx.users.findRef(topic.createdById))?.id ?? null) : null);
      const post = await tx.posts.create({
        slug: await freeSlug(topic, tx.posts),
        title: topic.title,
        excerpt: null,
        content,
        ...columns,
        // Left for the reviewer: the editor asks for it before the post can be published.
        topic: "",
        tags: [],
        status: "DRAFT",
        publishAt: null,
        publishedAt: null,
        generatedByAI: true,
        fromQueue: true,
        authorId,
      });
      if (!(await tx.blogTopics.finish(topic.id, post.id))) throw new AlreadyFinished();
      await tx.writing.setPost(session.id, post.id);
      await syncPostMediaUsage(tx, post.id, null, content);
      await tx.posts.releaseSlug(post.slug);
      await deps.audit({ action: "post.created", actor, entityType: "Post", entityId: post.id, before: null, after: auditView(post), meta: { topicId: topic.id } }, tx);
      return post.id;
    });
  } catch (error) {
    if (error instanceof AlreadyFinished) return null;
    throw error;
  }
}
