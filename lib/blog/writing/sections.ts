import { randomUUID } from "node:crypto";

import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import { firstUnfinished, headingOf, sectionIn, sectionPrint, type PlacedSection } from "@sahan-sac/blog-kit/sections";
import { generateSection, SUMMARY_MAX, TEXT_BEFORE_MAX } from "@sahan-sac/blog-kit/sections-ai";
import type { SourcesPreview } from "@sahan-sac/blog-kit/sources";

import type { SourceMention } from "@/lib/blog/sources/private";
import { extractText, sanitizeRich } from "@/lib/cms/rich-text";
import type { SectionClaim, SectionText, WritingSessionRow } from "@/lib/data/writing";

import type { WritingActor } from "./store";

// Writing one section of a session. The admin route and the Topic queue both
// run writeSection(); they differ in the actor, the Purpose and the deps
// (adminSectionDeps and queueSectionDeps in ./section-deps).

export type StepResult<T> =
  | { status: "ok"; value: T; mentions(text: string): SourceMention[] }
  /** The writer has not confirmed this text, or it changed since: show it and ask. */
  | { status: "sources"; preview: SourcesPreview }
  /** `error` is safe to show and store. */
  | { status: "refused"; error: string };

/** Where a section's text goes in a post body: the arguments of placeSection(). */
export interface Placement {
  sectionId: string;
  /** Sanitized. */
  html: string;
  /** The Outline as it was before this text. */
  sections: PlacedSection[];
}

export interface SavedPost {
  placement: Placement;
  /** The post's `updatedAt` before and after: an open editor that has `before` may take `after`. */
  before: string;
  after: string;
}

/** A finished text that was not saved, because the Outline or the section changed meanwhile. */
export type LateSection = Omit<SectionText, "token" | "sessionVersion">;

export type SaveResult =
  | { status: "saved"; session: WritingSessionRow; post: SavedPost | null }
  /** The Outline, the section or its text in the post changed. Nothing was saved; the claim is over. */
  | { status: "changed" }
  /** The claim expired and someone else took it. Nothing was saved. */
  | { status: "lost" }
  /** The post is gone or not a draft any more. Nothing was saved; the claim is over. */
  | { status: "closed" };

export interface SectionDeps {
  find(sessionId: string): Promise<WritingSessionRow | null>;
  /** The session's post, or null when it has none (a Topic before its draft exists). */
  post(session: WritingSessionRow): Promise<{ content: string; draft: boolean } | null>;
  /** The one place where a step gets its sources text and its Providers. `run` uses only what it is given. */
  step<T>(session: WritingSessionRow, actor: WritingActor, run: (given: { sourcesText: string; ai: BlogAiDeps }) => Promise<T>): Promise<StepResult<T>>;
  claim(claim: SectionClaim, now: Date, until: Date): Promise<WritingSessionRow | null>;
  release(claim: SectionClaim): Promise<unknown>;
  fail(claim: SectionClaim, error: string): Promise<unknown>;
  /** Saves the text and, when the session has a post, puts it there. `seen` is the section's print in the post when its prompt was built. */
  save(actor: WritingActor, text: SectionText, seen: string): Promise<SaveResult>;
}

export interface SectionTarget {
  sessionId: string;
  /** Left out: the first unfinished section. */
  sectionId?: string;
  /** Write a finished section again. Without it a finished section answers "done". */
  rewrite?: boolean;
  /** The session version the caller saw; left out by the queue. */
  expectedVersion?: number;
}

export interface WriteSectionContext {
  /** Null is the system (the Topic queue). */
  actor: WritingActor;
  /** The Purpose in the AI activity log: "blog-steps" or "blog-queue". */
  purpose: string;
  deps: SectionDeps;
}

export type WriteSectionResult =
  /** `mentions`: names or links of private sources found in the text; show them. */
  | { status: "saved"; sectionId: string; session: WritingSessionRow; post: SavedPost | null; mentions: SourceMention[] }
  /** Already written, found after the claim was taken. No model was called. */
  | { status: "done"; sectionId: string; session: WritingSessionRow }
  /** Every section is written. No model was called. */
  | { status: "complete"; session: WritingSessionRow }
  /** The claim was refused: another request is writing a section of this session. Not a failure. */
  | { status: "busy" }
  /** The Outline is not the one the caller saw. Nothing was written. */
  | { status: "stale"; session: WritingSessionRow }
  /** `late` is null when the section was removed from the Outline. Ask, then use applyLateSection(). */
  | { status: "changed"; session: WritingSessionRow; late: LateSection | null; mentions: SourceMention[] }
  | { status: "sources"; preview: SourcesPreview }
  /** The finished sections are kept; the same call tries again. */
  | { status: "failed"; error: string; session: WritingSessionRow | null }
  /** No such session, or no such section in it. */
  | { status: "gone" };

/** Longer than a request may run (60 s), so only a crash leaves a claim to expire. */
export const CLAIM_MS = 75_000;

const NOT_A_DRAFT = "Only a draft can be written in steps.";
const UNEXPECTED = "Something went wrong while this section was written. Try again.";

/** The Outline as placeSection() wants it. */
export const placedSections = (session: WritingSessionRow): PlacedSection[] =>
  session.sections.map(({ id, state, html }) => ({ id, writtenAs: state === "done" ? headingOf(html) : null }));

/**
 * Writes one section and saves it; about 50 s at most, so run one per request.
 * An unexpected error ends the claim and is thrown on.
 */
export async function writeSection(target: SectionTarget, { actor, purpose, deps }: WriteSectionContext): Promise<WriteSectionResult> {
  const { sessionId, expectedVersion, rewrite = false } = target;
  const isStale = (session: WritingSessionRow) => expectedVersion !== undefined && session.version !== expectedVersion;

  const found = await deps.find(sessionId);
  if (!found) return { status: "gone" };
  if (isStale(found)) return { status: "stale", session: found };
  if (found.sections.length === 0) return { status: "failed", error: "The Outline has no sections yet.", session: found };
  const sectionId = target.sectionId ?? firstUnfinished(found.sections)?.id;
  if (!sectionId) return { status: "complete", session: found };
  if (!found.sections.some(({ id }) => id === sectionId)) return { status: "gone" };

  const claim: SectionClaim = { sessionId, sectionId, token: randomUUID() };
  const now = new Date();
  // Everything below uses the session as read after the claim.
  const session = await deps.claim(claim, now, new Date(now.getTime() + CLAIM_MS));
  if (!session) return { status: "busy" };

  const failed = async (error: string): Promise<WriteSectionResult> => {
    await deps.fail(claim, error);
    return { status: "failed", error, session: await deps.find(sessionId) };
  };

  try {
    const index = session.sections.findIndex(({ id }) => id === sectionId);
    const section = session.sections[index];
    if (!section || isStale(session)) {
      await deps.release(claim);
      return { status: "stale", session };
    }
    if (section.state === "done" && !rewrite) {
      await deps.release(claim);
      return { status: "done", sectionId, session };
    }
    const post = await deps.post(session);
    if (session.postId && !post?.draft) {
      await deps.release(claim);
      return { status: "failed", error: NOT_A_DRAFT, session };
    }

    const body = post?.content ?? "";
    const placed = placedSections(session);
    const written = session.sections.slice(0, index).filter(({ state }) => state === "done");
    const last = written.at(-1);
    // The writer may have edited the last section in the post, so that text comes first.
    const textBefore = last ? extractText(sectionIn(body, last.id, placed) ?? sanitizeRich(last.html)).slice(-TEXT_BEFORE_MAX) : "";

    const step = await deps.step(session, actor, ({ sourcesText, ai }) =>
      generateSection(
        {
          ...session,
          sourcesText,
          outline: session.sections,
          index,
          textBefore,
          earlier: written.map(({ heading, summary }) => ({ heading, summary })),
        },
        ai,
        { purpose }
      )
    );
    if (step.status === "sources") {
      await deps.release(claim);
      return { status: "sources", preview: step.preview };
    }
    if (step.status === "refused") return await failed(step.error);
    const reply = step.value;
    if (!reply.ok) return await failed(reply.error);

    const html = sanitizeRich(reply.html);
    const plain = extractText(html);
    const mentions = step.mentions(html);
    const text: SectionText = {
      ...claim,
      sessionVersion: session.version,
      sectionVersion: section.version,
      html,
      summary: reply.summary || plain.slice(0, SUMMARY_MAX),
      writtenBy: reply.model ? `${reply.provider}/${reply.model}` : reply.provider,
    };

    const result = await deps.save(actor, text, sectionPrint(sectionIn(body, sectionId, placed)));
    if (result.status === "saved") return { status: "saved", sectionId, session: result.session, post: result.post, mentions };
    const latest = await deps.find(sessionId);
    if (!latest) return { status: "gone" };
    if (result.status === "closed") return { status: "failed", error: NOT_A_DRAFT, session: latest };
    const current = latest.sections.find(({ id }) => id === sectionId);
    const late = current ? { sessionId, sectionId, sectionVersion: current.version, html, summary: text.summary, writtenBy: text.writtenBy } : null;
    return { status: "changed", session: latest, late, mentions };
  } catch (error) {
    // If this fails too, the claim expires; the first error is the one to report.
    await deps.fail(claim, UNEXPECTED).catch(() => undefined);
    throw error;
  }
}
