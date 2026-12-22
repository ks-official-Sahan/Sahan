import { z } from "zod";

import { chainItemSchema } from "@sahan-sac/ai-core/chain";
import { outlineEntriesSchema, WRITING_LENGTHS, WRITING_TONES } from "@sahan-sac/blog-kit/outline";
import { MAX_INSTRUCTIONS_LENGTH, MAX_RESOURCES_LENGTH } from "@sahan-sac/blog-kit/prompts";
import { slugify } from "@sahan-sac/blog-kit/slug";

import { postInputSchema } from "@/lib/blog/schema";
import { sourceRefsSchema, sourcesConfirmationSchema } from "@/lib/blog/sources/schema";

const idSchema = z.string().min(1).max(60);

/** The assistant's fields, without the Post sources: a page and the queue accept different kinds. */
export const writingSettingsSchema = z.object({
  brief: z.string().trim().min(1, "Say what the post should be about.").max(2000),
  instructions: z.string().trim().max(MAX_INSTRUCTIONS_LENGTH).default(""),
  reference: z.string().trim().max(MAX_RESOURCES_LENGTH).default(""),
  tone: z.enum(WRITING_TONES),
  length: z.enum(WRITING_LENGTHS),
  // Rechecked by loadAiRuntime before it is used.
  model: chainItemSchema.nullable().default(null),
});

/** `sources` is required: a page that forgot them would remove them. The action drops kinds the user may not use. */
const pageSettingsSchema = writingSettingsSchema.extend({ sources: sourceRefsSchema });

export const startWritingSchema = z.object({
  /** Null on the new-post page: the draft is saved first. */
  postId: idSchema.nullable(),
  settings: pageSettingsSchema,
});

export const saveWritingSchema = z.object({
  sessionId: idSchema,
  version: z.number().int().positive(),
  settings: pageSettingsSchema,
  sections: outlineEntriesSchema,
});

/** `confirmation`: the preview of the Post sources the writer read. Needed when the post has sources. */
export const planOutlineSchema = z.object({
  sessionId: idSchema,
  version: z.number().int().positive(),
  confirmation: sourcesConfirmationSchema.nullable().default(null),
});

const TITLE_FROM_BRIEF_MAX = 80;

/**
 * The new-post form as a first draft: what was typed is kept, a body and a
 * topic may be missing, and a missing title comes from the brief.
 */
export function firstDraft(raw: Record<string, unknown>, brief: string) {
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string).trim() : "");
  const title = text("title") || brief.trim().split("\n")[0]!.slice(0, TITLE_FROM_BRIEF_MAX).trim();
  return postInputSchema
    .extend({ content: z.string().trim().max(200_000).default(""), topic: z.string().trim().max(50).default("") })
    .safeParse({ ...raw, title, slug: slugify(text("slug") || title) || "post" });
}

/** No `sectionId`: the first unfinished section. */
export const writeSectionSchema = planOutlineSchema.extend({
  sectionId: idSchema.optional(),
  rewrite: z.boolean().default(false),
});

/** A finished text that came back to the writer with a question, and that the writer chose. */
export const lateSectionSchema = z.object({
  sessionId: idSchema,
  sectionId: idSchema,
  sectionVersion: z.number().int().positive(),
  html: z.string().min(1).max(100_000),
  summary: z.string().max(1000),
  writtenBy: z.string().min(1).max(200),
});
