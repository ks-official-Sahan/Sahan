import { z } from "zod";

// The Outline of a post that is written in steps: ordered sections, each with
// a heading and the writer's own notes. Shapes and limits only, safe for the
// browser; the call that asks a model for one is ./outline-ai.

export const WRITING_TONES = ["Professional", "Friendly", "Technical", "Casual"] as const;
export type WritingTone = (typeof WRITING_TONES)[number];
/** Medium and Long posts are written in steps; a Short one is written in one go. */
export const WRITING_LENGTHS = ["Short", "Medium", "Long"] as const;
export type WritingLength = (typeof WRITING_LENGTHS)[number];

export const OUTLINE_MAX_SECTIONS = 20;
export const OUTLINE_HEADING_MAX = 160;
export const OUTLINE_NOTES_MAX = 2000;

/** One section of an Outline as it is saved. Without an id it is a new section. */
export interface OutlineEntry {
  id?: string;
  heading: string;
  notes: string;
}

/** An Outline as the browser sends it. */
export const outlineEntriesSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(60).optional(),
      heading: z.string().trim().min(1, "Give every section a heading.").max(OUTLINE_HEADING_MAX),
      notes: z.string().trim().max(OUTLINE_NOTES_MAX),
    })
  )
  .max(OUTLINE_MAX_SECTIONS);

/** What every prompt of a session is built from. All of it is untrusted text. */
export interface WritingBrief {
  brief: string;
  instructions?: string;
  /** Reference text pasted by the writer. */
  reference?: string;
  tone: WritingTone;
  length: WritingLength;
  /** The chosen Post sources as plain text; empty when none are chosen. */
  sourcesText: string;
}

/** A copy with one item moved; the same order when `to` is past either end. */
export function moveSection<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
