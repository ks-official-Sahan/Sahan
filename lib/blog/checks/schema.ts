import { z } from "zod";

/** What a check route accepts: a saved post by id, or the fields of one not saved yet. */
export const checkTargetSchema = z.union([
  z.object({ postId: z.string().min(1).max(100) }),
  z.object({
    fields: z.object({
      title: z.string().max(200),
      excerpt: z.string().max(500),
      content: z.string().max(200_000),
      coverMediaId: z.string().max(100),
      coverAlt: z.string().max(200),
      seoTitle: z.string().max(70),
      seoDescription: z.string().max(200),
    }),
  }),
]);
