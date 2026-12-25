import { z } from "zod";

import { CHAT_SESSION_ID } from "./conversation";

// sessionId is an opaque id the browser makes: a grouping key that proves
// nothing (conversation-cookie.ts does). message is what the visitor typed.
export const chatRequestSchema = z.object({
  sessionId: z.string().regex(CHAT_SESSION_ID, "sessionId must be 8-128 characters of letters, digits, - or _"),
  // Postgres refuses a text with \u0000, and the message would be missing from the transcript.
  message: z
    .string()
    .transform((text) => text.replace(/[^\P{Cc}\n\t]/gu, ""))
    .pipe(z.string().trim().min(1, "message is required").max(1000, "message is too long")),
});
