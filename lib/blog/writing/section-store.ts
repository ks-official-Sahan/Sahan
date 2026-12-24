import "server-only";

import { snapshotOf } from "@sahan-sac/blog-kit/revisions";
import { placeSection, sectionIn, sectionPrint } from "@sahan-sac/blog-kit/sections";

import { audit } from "@/lib/admin/audit";
import { syncPostMediaUsage } from "@/lib/blog/media-ids";
import { bodyColumns } from "@/lib/blog/post-columns";
import { sanitizeRich } from "@/lib/cms/rich-text";
import { withTx } from "@/lib/data";
import type { PostRow } from "@/lib/data/posts";
import type { Repos } from "@/lib/data/repos";
import type { SectionText, WritingSessionRow } from "@/lib/data/writing";

import { placedSections, type LateSection, type Placement, type SavedPost, type SaveResult } from "./sections";
import { headingsPrivate, type WritingActor } from "./store";

// Saving a section: its text, the post's body, the revision and the audit row
// in one transaction.

/** The post was saved between the read and the write. Rolls back; run it again on the new body. */
class PostMoved extends Error {}

const TRIES = 3;

async function putInPost(tx: Repos, actor: WritingActor, post: PostRow, placement: Placement): Promise<SavedPost> {
  const content = placeSection(post.content, placement);
  const row = await tx.posts.updateIfUnchanged(post.id, post.updatedAt, { content, ...bodyColumns(content) });
  if (!row) throw new PostMoved();
  await tx.postRevisions.create({ postId: post.id, title: post.title, data: snapshotOf(post), reason: "ai", createdById: actor?.id ?? null });
  await syncPostMediaUsage(tx, post.id, row.coverMediaId, row.content);
  return { placement, before: post.updatedAt.toISOString(), after: row.updatedAt.toISOString() };
}

/** The last part of both saves, after the section's own row was written. */
async function finish(tx: Repos, actor: WritingActor, before: WritingSessionRow, post: PostRow | null, text: LateSection, fromBrowser = false): Promise<SaveResult> {
  const { sectionId, html, writtenBy } = text;
  const saved = post ? await putInPost(tx, actor, post, { sectionId, html, sections: placedSections(before) }) : null;
  const heading = headingsPrivate(before) ? undefined : before.sections.find(({ id }) => id === sectionId)?.heading;
  await audit(
    {
      action: "post.section.written",
      actor,
      entityType: before.postId ? "Post" : "BlogTopic",
      entityId: before.postId ?? before.topicId,
      before: null,
      after: { sectionId, heading, writtenBy },
      // The writer chose a late text: it and the model name came back from the browser, so neither is proven.
      ...(fromBrowser ? { meta: { fromBrowser } } : {}),
    },
    tx
  );
  const session = await tx.writing.find(before.id);
  return session ? { status: "saved", session, post: saved } : { status: "lost" };
}

async function retried(run: (tx: Repos) => Promise<SaveResult>): Promise<SaveResult | null> {
  for (let i = 0; i < TRIES; i += 1) {
    try {
      return await withTx(run);
    } catch (error) {
      if (!(error instanceof PostMoved)) throw error;
    }
  }
  return null;
}

/** Saves a new text under its claim. Every result but a thrown error leaves the claim over. */
export async function saveSectionAs(actor: WritingActor, text: SectionText, seen: string): Promise<SaveResult> {
  const result = await retried(async (tx) => {
    const before = await tx.writing.find(text.sessionId);
    if (!before) return { status: "lost" };
    const post = before.postId ? await tx.posts.find(before.postId) : null;
    if (before.postId) {
      const refused =
        post?.status !== "DRAFT" ? "closed" : sectionPrint(sectionIn(post.content, text.sectionId, placedSections(before))) !== seen ? "changed" : null;
      if (refused) {
        await tx.writing.release(text);
        return { status: refused };
      }
    }
    const saved = await tx.writing.saveSection(text);
    // Returned, not thrown: the claim's end has to be committed.
    if (saved !== "saved") return { status: saved };
    return finish(tx, actor, before, post, text);
  });
  if (result) return result;
  await withTx((tx) => tx.writing.release(text));
  return { status: "changed" };
}

/** Saves a late text the writer chose, over whatever the section says now. "changed": it changed again since the question. */
export async function applyLateSection(actor: WritingActor, late: LateSection): Promise<SaveResult> {
  // It comes back from a browser.
  const text = { ...late, html: sanitizeRich(late.html) };
  const result = await retried(async (tx) => {
    const before = await tx.writing.find(text.sessionId);
    if (!before) return { status: "lost" };
    const post = before.postId ? await tx.posts.find(before.postId) : null;
    if (before.postId && post?.status !== "DRAFT") return { status: "closed" };
    if (!(await tx.writing.applySection(text))) return { status: "changed" };
    return finish(tx, actor, before, post, text, true);
  });
  return result ?? { status: "changed" };
}
