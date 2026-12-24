import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { runTopicStep } from "@/lib/blog/topics/core";
import { topicStepDeps } from "@/lib/blog/topics/deps";
import { topicIdSchema } from "@/lib/blog/topics/schema";
import { limit } from "@/lib/cache/ratelimit";
import { log } from "@/lib/log";
import { checkOrigin } from "@/lib/security/check-origin";

// POST /api/admin/ai/topics/step. Body: { id }. Runs the next step of a started
// topic: the Outline, one section, or the draft. The page calls it again while
// the answer is "continue". Requires generateAI and editBlog; limited per user
// (ai:text:user). A step finishes even when the page is closed.

export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };
const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE });
const bodySchema = z.object({ id: topicIdSchema });

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "generateAI") || !hasPermission(user, "editBlog")) return notFound();
  if (!checkOrigin(request.headers, request)) return new NextResponse(null, { status: 403, headers: NO_STORE });

  const limited = await limit("ai:text:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "Writing");

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: NO_STORE });

  try {
    return NextResponse.json(await runTopicStep(parsed.data.id, user, topicStepDeps()), { headers: NO_STORE });
  } catch (error) {
    log.error("topic step failed", { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ error: "This step did not finish. Continue to try it again." }, { status: 500, headers: NO_STORE });
  }
}
