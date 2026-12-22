"use server";

import { revalidatePath } from "next/cache";

import { ensureUniqueSlug } from "@sahan-sac/blog-kit/slug";
import { MAX_SOURCES } from "@sahan-sac/blog-kit/sources";

import { authorizeAction } from "@/lib/actions/guard";
import { audit } from "@/lib/admin/audit";
import { hasPermission } from "@/lib/auth/dal";
import { syncPostMediaUsage } from "@/lib/blog/media-ids";
import { auditView, bodyColumns } from "@/lib/blog/post-columns";
import { firstDraft, saveWritingSchema, startWritingSchema } from "@/lib/blog/writing/schema";
import { outlineAudit, saveOutlineAs } from "@/lib/blog/writing/store";
import { chosenSources } from "@/lib/blog/writing/core";
import { writingView, type WritingView } from "@/lib/blog/writing/view";
import { isDbUnavailable, repos, withTx } from "@/lib/data";
import { UniqueViolation } from "@/lib/data/errors";
import { log } from "@/lib/log";

// Writing a post in steps: starting a session and saving its Outline. The AI
// call that plans one is POST /api/admin/ai/writing/outline. Both need
// generateAI as well as editBlog, and only a draft is written in steps.

export type WritingResult =
  | { ok: true; postId: string; writing: WritingView }
  /** `latest` is set when someone else changed the Outline: nothing was saved, and the page asks. */
  | { ok: false; error: string; latest?: WritingView };

const NOT_ALLOWED = "You do not have permission to do that.";
const NOT_A_DRAFT = "Only a draft can be written in steps. Move the post to draft first.";
const DB_SLOW = "The database did not respond in time, so nothing was saved. Your text is still here: try again.";
const UNEXPECTED = "Something went wrong. Please try again.";

const refuse = (error: string, latest?: WritingView): WritingResult => ({ ok: false, error, ...(latest ? { latest } : {}) });

function failed(what: string, error: unknown): WritingResult {
  if (isDbUnavailable(error)) return refuse(DB_SLOW);
  log.error(`${what} failed`, { error: error instanceof Error ? error.message : String(error) });
  return refuse(UNEXPECTED);
}

/**
 * Opens a writing session on a draft. Without a post (the new-post page) the
 * form is saved as a draft in the same transaction, keeping what was typed.
 */
export async function startWritingAction(input: unknown, form: FormData | null): Promise<WritingResult> {
  const auth = await authorizeAction("editBlog");
  if (!auth.ok) return refuse(auth.error);
  if (!hasPermission(auth.user, "generateAI")) return refuse(NOT_ALLOWED);
  const user = auth.user;

  const parsed = startWritingSchema.safeParse(input);
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? "Some fields need attention.");
  const { postId, settings } = parsed.data;

  try {
    if (postId) {
      const post = await repos.posts.find(postId);
      if (!post) return refuse("Post not found.");
      if (post.status !== "DRAFT") return refuse(NOT_A_DRAFT);
    }

    let draft: Parameters<typeof repos.posts.create>[0] | null = null;
    if (!postId) {
      const raw = Object.fromEntries(form?.entries() ?? []);
      const tags = String(raw.tags ?? "").split(",").map((tag) => tag.trim()).filter(Boolean);
      const first = firstDraft({ ...raw, tags }, settings.brief);
      if (!first.success) return refuse(first.error.issues[0]?.message ?? "Some fields need attention.");
      const { slug, ...fields } = first.data;
      draft = {
        ...bodyColumns(fields.content),
        slug: ensureUniqueSlug(slug, new Set(await repos.posts.slugsStartingWith(slug))),
        title: fields.title,
        content: fields.content,
        topic: fields.topic,
        tags: fields.tags,
        excerpt: fields.excerpt || null,
        coverMediaId: fields.coverMediaId || null,
        coverAlt: fields.coverAlt || null,
        seoTitle: fields.seoTitle || null,
        seoDescription: fields.seoDescription || null,
        canonicalUrl: fields.canonicalUrl || null,
        noindex: fields.noindex,
        status: "DRAFT",
        publishAt: null,
        publishedAt: null,
        generatedByAI: true,
        authorId: user.id,
      };
    }

    const session = await withTx(async (tx) => {
      let id = postId;
      if (draft) {
        const post = await tx.posts.create(draft);
        id = post.id;
        await syncPostMediaUsage(tx, post.id, post.coverMediaId, post.content);
        await tx.posts.releaseSlug(post.slug);
        await audit({ action: "post.created", actor: user, entityType: "Post", entityId: post.id, before: null, after: auditView(post) }, tx);
      }
      const created = await tx.writing.create({ ...settings, sources: chosenSources(settings.sources, [], user), postId: id!, createdById: user.id });
      await audit({ action: "post.outline.started", actor: user, entityType: "Post", entityId: id, before: null, after: outlineAudit(created) }, tx);
      return created;
    });
    if (draft) revalidatePath("/admin/blog");
    return { ok: true, postId: session.postId!, writing: writingView(session, auth.user) };
  } catch (error) {
    if (error instanceof UniqueViolation) {
      const latest = postId ? await repos.writing.findByPost(postId) : null;
      return latest
        ? refuse("Someone else already started an Outline for this post.", writingView(latest, auth.user))
        : refuse("Another post took this slug at the same moment. Try again.");
    }
    return failed("start writing in steps", error);
  }
}

/** Saves the Outline and the assistant's fields, unless someone else saved first. */
export async function saveWritingAction(input: unknown): Promise<WritingResult> {
  const auth = await authorizeAction("editBlog");
  if (!auth.ok) return refuse(auth.error);
  if (!hasPermission(auth.user, "generateAI")) return refuse(NOT_ALLOWED);

  const parsed = saveWritingSchema.safeParse(input);
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? "Some fields need attention.");
  const { sessionId, version, settings, sections } = parsed.data;

  const changed = (latest: WritingView) => refuse("Someone else changed this Outline after you opened it.", latest);
  try {
    const before = await repos.writing.find(sessionId);
    if (!before?.postId) return refuse("This Outline no longer exists.");
    if (before.version !== version) return changed(writingView(before, auth.user));
    const post = await repos.posts.find(before.postId);
    if (post?.status !== "DRAFT") return refuse(NOT_A_DRAFT);

    const sources = chosenSources(settings.sources, before.sources, auth.user);
    if (sources.length > MAX_SOURCES) return refuse(`Choose fewer Post sources: a post has at most ${MAX_SOURCES}, with the private ones it already uses.`);
    const saved = await saveOutlineAs(auth.user, before, { settings: { ...settings, sources }, sections }, "post.outline.saved");
    if (saved) return { ok: true, postId: before.postId, writing: writingView(saved, auth.user) };
    const latest = await repos.writing.find(sessionId);
    return latest ? changed(writingView(latest, auth.user)) : refuse("This Outline no longer exists.");
  } catch (error) {
    return failed("save Outline", error);
  }
}
