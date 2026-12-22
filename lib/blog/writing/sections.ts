import type { BlogAiDeps } from "@sahan-sac/blog-kit/deps";
import type { PlacedSection } from "@sahan-sac/blog-kit/sections";
import type { SourcesPreview } from "@sahan-sac/blog-kit/sources";

import type { SourceMention } from "@/lib/blog/sources/private";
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

/**
 * Writes one section and saves it; about 50 s at most, so run one per request.
 * An unexpected error ends the claim and is thrown on.
 */
export async function writeSection(_target: SectionTarget, _context: WriteSectionContext): Promise<WriteSectionResult> {
  throw new Error("Not built yet (#155).");
}
