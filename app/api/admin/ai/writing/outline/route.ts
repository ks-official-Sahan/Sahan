import { NextResponse, type NextRequest } from "next/server";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { planOutline } from "@/lib/blog/writing/core";
import { planDeps } from "@/lib/blog/writing/deps";
import { planOutlineSchema } from "@/lib/blog/writing/schema";
import { writingView } from "@/lib/blog/writing/view";
import { limit } from "@/lib/cache/ratelimit";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { checkOrigin } from "@/lib/security/check-origin";
import { keepRunning } from "@/lib/ai/keep-running";

// POST /api/admin/ai/writing/outline. Body: { sessionId, version, sources? }; `sources` is
// what the writer confirmed in the Post sources preview. Asks a
// model for the Outline of a saved writing session and replaces the present
// one. Requires generateAI and editBlog; limited per user (ai:text:user).
// 409 carries the newest Outline, with the plan when one was made, or the
// Post sources preview to confirm.

export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };
const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE });
const refuse = (status: number, error: string, extra: object = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status, headers: NO_STORE });

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "generateAI") || !hasPermission(user, "editBlog")) return notFound();
  if (!checkOrigin(request.headers, request)) return new NextResponse(null, { status: 403, headers: NO_STORE });

  const limited = await limit("ai:text:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "Outline planning");

  const parsed = planOutlineSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, "Invalid request.");
  const { sessionId, version, sources } = parsed.data;

  try {
    const session = await repos.writing.find(sessionId);
    // A Topic's session has no post yet; it is planned by the queue, not here.
    const post = session?.postId ? await repos.posts.find(session.postId) : null;
    if (!post) return notFound();
    if (post.status !== "DRAFT") return refuse(409, "Only a draft can be written in steps.");

    const result = await keepRunning(planOutline(sessionId, planDeps(user, sources), { expectedVersion: version, signal: request.signal }));
    switch (result.status) {
      case "planned":
        return NextResponse.json({ ok: true, writing: writingView(result.session, user), mentions: result.mentions }, { headers: NO_STORE });
      case "changed":
        return refuse(409, "The Outline changed while the new one was being planned.", { latest: writingView(result.session, user), proposal: result.proposal, mentions: result.mentions });
      case "stale":
        return refuse(409, "Someone else changed this Outline after you opened it.", { latest: writingView(result.session, user) });
      case "sources":
        return refuse(409, "Check the Post sources again: they are not confirmed as they are now.", { sources: result.reason, preview: result.preview });
      case "gone":
        return notFound();
      case "failed":
        return refuse(502, result.error);
    }
  } catch (error) {
    log.error("plan Outline failed", { error: error instanceof Error ? error.message : String(error) });
    return refuse(500, "Something went wrong. Please try again.");
  }
}
