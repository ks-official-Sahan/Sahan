import type { ChainItem } from "@sahan-sac/ai-core/chain";
import type { OutlineEntry, WritingLength, WritingTone } from "@sahan-sac/blog-kit/outline";
import type { PostSourceRef } from "@sahan-sac/blog-kit/sources";

/** What the writer asked for. Any change to it makes a new session version. */
export interface WritingSettings {
  brief: string;
  instructions: string;
  /** Reference text pasted by the writer. */
  reference: string;
  tone: WritingTone;
  length: WritingLength;
  /** The model chosen for this post, or null for the blog's Chain. */
  model: ChainItem | null;
  /** Private ones included: show them only through visibleSourceRefs. */
  sources: PostSourceRef[];
}

export type WritingSectionState = "waiting" | "done" | "failed";

export interface WritingSectionRow {
  id: string;
  sessionId: string;
  position: number;
  heading: string;
  notes: string;
  /** "Writing" is never stored: it is an unexpired claim on the session. */
  state: WritingSectionState;
  /** Sanitized when written; sanitize it again before showing it. */
  html: string;
  /** What later sections are told this one said. */
  summary: string;
  /** "provider/model" that wrote the text. */
  writtenBy: string | null;
  error: string | null;
  /** Goes up when the heading, the notes or the text change; a move alone does not change it. */
  version: number;
  updatedAt: Date;
}

export interface WritingSessionRow extends WritingSettings {
  id: string;
  postId: string | null;
  topicId: string | null;
  /** Goes up on every change to the Outline (a move too) or the settings. A finished section does not change it. */
  version: number;
  claimToken: string | null;
  claimedSectionId: string | null;
  claimUntil: Date | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** The Outline, in order. */
  sections: WritingSectionRow[];
}

export interface NewWritingSession extends WritingSettings {
  postId?: string;
  topicId?: string;
  createdById: string | null;
}

export interface SectionClaim {
  sessionId: string;
  sectionId: string;
  token: string;
}

/** A finished text, with the versions its prompt was built from. */
export interface SectionText extends SectionClaim {
  sessionVersion: number;
  sectionVersion: number;
  html: string;
  summary: string;
  writtenBy: string;
}

/**
 * Writing sessions and their sections. Methods marked "inside withTx" run
 * several statements and lock the session row first, so an Outline save and a
 * section save of the same session never interleave.
 */
export interface WritingRepo {
  find(id: string): Promise<WritingSessionRow | null>;
  findByPost(postId: string): Promise<WritingSessionRow | null>;
  /** A session with no sections. Throws UniqueViolation when the post or topic already has one. */
  create(input: NewWritingSession): Promise<WritingSessionRow>;
  /** Gives a Topic's session its post. Throws UniqueViolation when the post already has a session. */
  setPost(id: string, postId: string): Promise<void>;
  /** Writes settings if the session is still at `expectedVersion`; false when it changed or is gone. */
  saveSettings(id: string, expectedVersion: number, settings: Partial<WritingSettings>): Promise<boolean>;
  /**
   * Replaces the Outline if the session is still at `expectedVersion`; null when
   * it changed or is gone. An entry with the id of a present section keeps that
   * section with its text; an entry without one is new; a section left out is
   * deleted with its text. Inside withTx.
   */
  saveOutline(id: string, expectedVersion: number, sections: readonly OutlineEntry[]): Promise<WritingSessionRow | null>;
  /**
   * Takes the session for one section with a single conditional UPDATE: only
   * when nobody holds it or the old claim expired before `now`. Returns the
   * session as read after the claim; build the prompt from it and hand its
   * versions back to saveSection. Null when another section is being written,
   * or when the section or session is gone.
   */
  claim(claim: SectionClaim, now: Date, until: Date): Promise<WritingSessionRow | null>;
  /** Gives a claim back without a result (the writer stopped). False when the token no longer holds it. */
  release(claim: SectionClaim): Promise<boolean>;
  /**
   * Ends the claim and saves the text. "lost": the claim went to someone else,
   * nothing was written. "changed": the Outline or the section changed after the
   * claim; the claim is ended but the text is not saved, so ask the writer and
   * use applySection. Inside withTx.
   */
  saveSection(text: SectionText): Promise<"saved" | "changed" | "lost">;
  /**
   * Ends the claim and records why it failed. A finished section keeps its text
   * and its "done" state, with only the error set. False when the claim was
   * lost, and then nothing is written. Inside withTx.
   */
  failSection(claim: SectionClaim, error: string): Promise<boolean>;
  /**
   * Saves a late text the writer accepted, if the section is still at
   * `sectionVersion` (the one the writer saw when asked). False when it changed
   * again or is gone.
   */
  applySection(text: Omit<SectionText, "token" | "sessionVersion">): Promise<boolean>;
  /** Sessions are not tied to posts by a foreign key: call this in the transaction that deletes the posts. */
  deleteForPosts(postIds: string[]): Promise<void>;
}
