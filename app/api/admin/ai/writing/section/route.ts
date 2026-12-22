import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { writeSectionSchema } from "@/lib/blog/writing/schema";
import { adminSectionDeps } from "@/lib/blog/writing/section-deps";
import { writeSection } from "@/lib/blog/writing/sections";
import { writingView } from "@/lib/blog/writing/view";
import { limit } from "@/lib/cache/ratelimit";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { checkOrigin } from "@/lib/security/check-origin";

// POST /api/admin/ai/writing/section. Body: writeSectionSchema. Writes one
// section of a saved writing session and saves it in the draft; the page asks
// for the next one when this one is saved. Requires generateAI and editBlog;
// limited per user (ai:text:user). A closed page does not stop it: the section
// is still saved.

export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };
const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE });
const refuse = (status: number, error: string, extra: object = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: NO_STORE });

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "generateAI") || !hasPermission(user, "editBlog")) return notFound();
  if (!checkOrigin(request.headers, request)) return new NextResponse(null, { status: 403, headers: NO_STORE });

  const limited = await limit("ai:text:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "Section writing");

  const parsed = writeSectionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, "Invalid request.");
  const { sessionId, version, sectionId, rewrite, confirmation } = parsed.data;

  try {
    // A Topic's session has no post yet; the queue writes it, not this page.
    if (!(await repos.writing.find(sessionId))?.postId) return notFound();

    const result = await writeSection(
      { sessionId, sectionId, rewrite, expectedVersion: version },
      { actor: user, purpose: "blog-steps", deps: adminSectionDeps(confirmation) }
    );
    switch (result.status) {
      case "saved":
        revalidatePath("/admin/blog");
        return NextResponse.json(
          { ok: true, writing: writingView(result.session, user), sectionId: result.sectionId, post: result.post, mentions: result.mentions.length },
          { headers: NO_STORE }
        );
      case "done":
      case "complete":
        // Written by another request, so this page does not have the text yet.
        return NextResponse.json({ ok: true, writing: writingView(result.session, user), sectionId: null, post: null, mentions: 0 }, { headers: NO_STORE });
      case "busy":
        return refuse(409, "A section of this post is already being written. Try again in about a minute.");
      case "stale":
        return refuse(409, "Someone else changed this Outline after you opened it. Nothing was written.", { latest: writingView(result.session, user) });
      case "changed":
        return refuse(409, "The Outline or this section changed while it was being written.", {
          latest: writingView(result.session, user),
          late: result.late,
          mentions: result.mentions.length,
        });
      case "sources":
        return refuse(409, "The Post sources changed since you previewed them. Check the new preview, then continue writing.", { sourcesPreview: result.preview });
      case "failed":
        return refuse(502, result.error, result.session ? { latest: writingView(result.session, user) } : {});
      case "gone":
        return notFound();
    }
  } catch (error) {
    log.error("write section failed", { error: error instanceof Error ? error.message : String(error) });
    return refuse(500, "Something went wrong. Please try again.");
  }
}
