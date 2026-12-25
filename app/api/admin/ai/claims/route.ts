import { NextResponse, type NextRequest } from "next/server";

import { realBlogDeps } from "@sahan-sac/blog-kit/deps";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { recordAiRun } from "@/lib/ai/activity/record";
import { keepRunning } from "@/lib/ai/keep-running";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { runClaimsCheck } from "@/lib/blog/checks/claims";
import { savedPostFields } from "@/lib/blog/checks/load";
import { checkTargetSchema } from "@/lib/blog/checks/schema";
import { aiForPost, NO_PRIVATE_PROVIDER } from "@/lib/blog/sources/private";
import { realSourceDeps } from "@/lib/blog/sources/readers";
import { limit } from "@/lib/cache/ratelimit";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { checkOrigin } from "@/lib/security/check-origin";

// POST /api/admin/ai/claims: the claims check, sent only when the writer
// presses its button. Requires publishBlog (it is part of the check before
// publishing) and generateAI, and editBlog to read a saved post. Body: as /api/admin/blog/check. It reads and
// changes nothing but the AI log, and its failure never touches that check.

// This route may run 60 s; the AI chain stops at 48 s.
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store" };
const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE });

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "publishBlog") || !hasPermission(user, "generateAI")) return notFound();
  if (!checkOrigin(request.headers, request)) return new NextResponse(null, { status: 403, headers: NO_STORE });

  const limited = await limit("ai:text:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "AI assist");

  const runtime = await loadAiRuntime("blog");
  if (!blogAvailable(runtime)) return notFound();

  const parsed = checkTargetSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400, headers: NO_STORE });
  if ("postId" in parsed.data && !hasPermission(user, "editBlog")) return notFound();

  try {
    const postId = "postId" in parsed.data ? parsed.data.postId : null;
    const [fields, session] = await Promise.all([
      "fields" in parsed.data ? parsed.data.fields : savedPostFields(parsed.data.postId),
      postId ? repos.writing.findByPost(postId) : null,
    ]);
    if (!fields) return notFound();
    const ai = await aiForPost(postId, realBlogDeps(runtime.providers, undefined, recordAiRun, runtime.reserve));
    if (!ai) return NextResponse.json({ ok: false, error: NO_PRIVATE_PROVIDER }, { status: 409, headers: NO_STORE });
    const result = await keepRunning(
      runClaimsCheck(fields, session, { actor: user, sources: realSourceDeps(), ai, signal: request.signal })
    );
    return NextResponse.json(result, { status: result.ok ? 200 : 502, headers: NO_STORE });
  } catch (error) {
    // The name only: a message can quote the post or a source.
    log.error("claims check failed", { error: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500, headers: NO_STORE });
  }
}
