import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { previewSources } from "@/lib/blog/sources/core";
import { realSourceDeps } from "@/lib/blog/sources/readers";
import { sourceEditsSchema, sourceRefsSchema } from "@/lib/blog/sources/schema";
import { limit } from "@/lib/cache/ratelimit";
import { checkOrigin } from "@/lib/security/check-origin";

const bodySchema = z.object({ sources: sourceRefsSchema, edits: sourceEditsSchema.optional() });

// POST /api/admin/ai/sources/preview: the exact text the selected Post sources
// add to a request, and its digest. Sending needs that digest. Requires
// generateAI. Calls no AI provider.
export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "generateAI")) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  if (!checkOrigin(request.headers, request)) return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });

  const limited = await limit("ai:sources:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "Post sources");

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Those sources cannot be used." }, { status: 400, headers: { "Cache-Control": "no-store" } });

  return NextResponse.json(await previewSources(parsed.data.sources, user, realSourceDeps(), { includePrivate: true, edits: parsed.data.edits }), { headers: { "Cache-Control": "no-store" } });
}
