import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";

import { realBlogDeps, type BlogAiDeps } from "@sahan-sac/blog-kit/deps";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { recordAiRun } from "@/lib/ai/activity/record";
import { blogAvailable } from "@/lib/ai/availability";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { aiForPost, NO_PRIVATE_PROVIDER } from "@/lib/blog/sources/private";
import { limit } from "@/lib/cache/ratelimit";
import { checkOrigin } from "@/lib/security/check-origin";

// The checks every suggestion route shares, in the order of ../draft/route.ts.
// Suggestions belong to the post editor, so editBlog is needed as well.

const NO_STORE = { "Cache-Control": "no-store" };

export async function openSuggestion<T extends { postId?: string }>(request: NextRequest, schema: z.ZodType<T>, invalid: string): Promise<{ response: NextResponse } | { data: T; ai: BlogAiDeps }> {
  const notFound = () => ({ response: new NextResponse(null, { status: 404, headers: NO_STORE }) });
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "generateAI") || !hasPermission(user, "editBlog")) return notFound();
  if (!checkOrigin(request.headers, request)) return { response: new NextResponse(null, { status: 403, headers: NO_STORE }) };

  const limited = await limit("ai:text:user", user.id);
  if (!limited.ok) return { response: rateLimitedResponse(limited.resetSeconds, "AI assist") };

  const runtime = await loadAiRuntime("blog");
  if (!blogAvailable(runtime)) return notFound();

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return { response: NextResponse.json({ ok: false, error: invalid }, { status: 400, headers: NO_STORE }) };
  const ai = await aiForPost(parsed.data.postId, realBlogDeps(runtime.providers, await blogSiteWithGuidance(), recordAiRun, runtime.reserve));
  if (!ai) return { response: NextResponse.json({ ok: false, error: NO_PRIVATE_PROVIDER }, { status: 409, headers: NO_STORE }) };
  return { data: parsed.data, ai };
}

export const suggestionResponse = (result: { ok: true } | { ok: false; error: string }): NextResponse => NextResponse.json(result, { status: result.ok ? 200 : 502, headers: NO_STORE });
