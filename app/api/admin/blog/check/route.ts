import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { checkBeforePublishing, savedPostFields } from "@/lib/blog/checks/load";
import { limit } from "@/lib/cache/ratelimit";
import { log } from "@/lib/log";
import { checkOrigin } from "@/lib/security/check-origin";

// POST /api/admin/blog/check: the check before publishing, without AI.
// Requires publishBlog. Body: { postId } for a saved post, or { fields } for
// one not saved yet. A route, not a Server Action: Next runs a client's
// actions one after another, so a slow check would hold back Publish.

// At most 20 links, all at once, each with a 5 s limit and one 5 s name lookup.
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store" };

const bodySchema = z.union([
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

const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE });

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "publishBlog")) return notFound();
  if (!checkOrigin(request.headers, request)) return new NextResponse(null, { status: 403, headers: NO_STORE });

  const limited = await limit("blog:check:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "The check");

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: NO_STORE });

  try {
    const postId = "postId" in parsed.data ? parsed.data.postId : undefined;
    const fields = "fields" in parsed.data ? parsed.data.fields : await savedPostFields(parsed.data.postId);
    if (!fields) return notFound();
    return NextResponse.json(await checkBeforePublishing(fields, postId), { headers: NO_STORE });
  } catch (error) {
    // Never the post's text: it may hold the very secret the check looks for.
    log.error("blog check failed", { error: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: "The check did not run." }, { status: 500, headers: NO_STORE });
  }
}
