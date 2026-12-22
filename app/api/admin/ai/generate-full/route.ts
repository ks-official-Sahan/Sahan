import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { recordAiRun } from "@/lib/ai/activity/record";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { limit } from "@/lib/cache/ratelimit";
import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { checkOrigin } from "@/lib/security/check-origin";
import { getEnv } from "@/lib/env";
import { realBlogDeps } from "@sahan-sac/blog-kit/deps";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { generateFullPost } from "@sahan-sac/blog-kit/helpers";

// POST /api/admin/ai/generate-full. Requires generateAI, rate limited per
// user (ai:post:user, shared with the streamed generate-post). Body:
// { prompt, tone, length }. `prompt` is untrusted admin input, fenced as
// data by lib/ai/guard.ts before it reaches a model
// (docs/plan/admin-cms-adr.md, Step 12). Returns every field the blog editor
// form has (title, excerpt, topic, tags, SEO, body) from one AI call.

// Vercel Hobby allows at most 60 s; the AI chain stops at 50 s (lib/ai/blog.ts).
export const maxDuration = 60;

const bodySchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  tone: z.enum(["professional", "casual", "technical", "enthusiastic"]).default("professional"),
  length: z.enum(["short", "medium", "long"]).default("medium"),
});

const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
const forbidden = () => new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "generateAI")) return notFound();

  if (!checkOrigin(request.headers, request)) return forbidden();

  const limited = await limit("ai:post:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "Post generation");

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
    return NextResponse.json({ ok: false, error: "A prompt is required." }, { status: 400 });
  }

  const result = await generateFullPost(parsed.data, realBlogDeps(runtime.providers, await blogSiteWithGuidance(), recordAiRun, runtime.reserve));
  if (!result.ok) return NextResponse.json(result, { status: 502, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
