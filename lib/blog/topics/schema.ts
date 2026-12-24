import { z } from "zod";

import { WRITING_LENGTHS, WRITING_TONES } from "@sahan-sac/blog-kit/outline";
import { MAX_INSTRUCTIONS_LENGTH } from "@sahan-sac/blog-kit/prompts";

import { publicSourceRefsSchema } from "@/lib/blog/sources/schema";

export const topicIdSchema = z.string().min(1).max(60);

export const TOPIC_TITLE_MAX = 200;
/** The most topics the queue holds. */
export const TOPICS_MAX = 200;

/** The form posts its chosen Post sources as JSON. */
const jsonSources = z
  .string()
  .max(10_000)
  .transform((text, context): unknown => {
    try {
      return JSON.parse(text || "[]");
    } catch {
      context.addIssue({ code: "custom", message: "The Post sources could not be read." });
      return z.NEVER;
    }
  })
  // Public kinds only, for every role: nobody previews what the queue sends.
  .pipe(publicSourceRefsSchema);

export const topicInputSchema = z.object({
  title: z.string().trim().min(1, "Give the topic a title.").max(TOPIC_TITLE_MAX),
  notes: z.string().trim().max(MAX_INSTRUCTIONS_LENGTH),
  length: z.enum(WRITING_LENGTHS),
  tone: z.enum(WRITING_TONES),
  sources: jsonSources,
});
