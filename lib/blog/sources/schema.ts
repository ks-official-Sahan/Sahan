import { MAX_SOURCES, POST_SOURCE_KINDS, PUBLIC_SOURCE_KINDS } from "@sahan-sac/blog-kit/sources";
import { z } from "zod";

// The shape of Post sources in a request. Which kinds the caller may really use
// is decided by the server from live data (./core.ts), never from this.

const id = z.string().trim().min(1).max(220);

/** Any kind: writing in steps and the preview. */
export const sourceRefsSchema = z.array(z.object({ kind: z.enum(POST_SOURCE_KINDS), id })).max(MAX_SOURCES);

/** Public kinds only, for every role: one-click writing and the Topic queue. */
export const publicSourceRefsSchema = z.array(z.object({ kind: z.enum(PUBLIC_SOURCE_KINDS), id })).max(MAX_SOURCES);

/** What the writer confirmed: the digest of the preview they read. #157 adds the developer's edited texts. */
export const sourcesConfirmationSchema = z.object({ digest: z.string().regex(/^[a-f0-9]{64}$/) });
