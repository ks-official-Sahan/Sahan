import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { recordAiRun } from "@/lib/ai/activity/record";
import { keepRunning } from "@/lib/ai/keep-running";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { limit } from "@/lib/cache/ratelimit";
import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { checkOrigin } from "@/lib/security/check-origin";
import { getEnv } from "@/lib/env";
import { realBlogDeps } from "@sahan-sac/blog-kit/deps";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { aiForPost, NO_PRIVATE_PROVIDER } from "@/lib/blog/sources/private";
import { generateSeoSuggestion } from "@sahan-sac/blog-kit/generate";

// POST /api/admin/ai/seo. Requires generateAI, rate limited per user
// (ai:text:user). Body:
// { title, contentText, postId? }. Regenerates only seoTitle/seoDescription/excerpt
// from the post's current title and body text — the "Suggest SEO" button,
// distinct from the full-post generator.

// This route may run 60 s; the AI chain stops at 50 s (lib/ai/blog.ts).
export const maxDuration = 60;

const bodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  contentText: z.string().trim().min(1).max(20_000),
  /** The saved post the text belongs to: decides which Providers may read it. */
  postId: z.string().max(64).optional(),
});

const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
const forbidden = () => new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "generateAI")) return notFound();

  if (!checkOrigin(request.headers, request)) return forbidden();

  const limited = await limit("ai:text:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "AI assist");

  // Off (the blog AI switch) or no provider configured: the route does not exist.
  const runtime = await loadAiRuntime("blog");
  if (!blogAvailable(runtime)) return notFound();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "A title and some content are required." }, { status: 400 });
  }

  const { postId, ...input } = parsed.data;
  const ai = await aiForPost(postId, realBlogDeps(runtime.providers, await blogSiteWithGuidance("seo"), recordAiRun, runtime.reserve));
  if (!ai) return NextResponse.json({ ok: false, error: NO_PRIVATE_PROVIDER }, { status: 409, headers: { "Cache-Control": "no-store" } });

  const result = await keepRunning(generateSeoSuggestion(input, ai, { signal: request.signal }));
  if (!result.ok) return NextResponse.json(result, { status: 502, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ ok: true, ...result.seo }, { headers: { "Cache-Control": "no-store" } });
}
