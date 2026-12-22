import { NextResponse, type NextRequest } from "next/server";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { listSources } from "@/lib/blog/sources/core";
import { realSourceDeps } from "@/lib/blog/sources/readers";
import { limit } from "@/lib/cache/ratelimit";

// GET /api/admin/ai/sources: what the Post source picker may offer. Names and
// one short line each, never a body. Requires generateAI. Calls no AI provider.
// ?private=1 (writing in steps) adds private kinds, for a developer only.
export async function GET(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "generateAI")) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const limited = await limit("ai:sources:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "Post sources");

  return NextResponse.json(await listSources(user, realSourceDeps(), { includePrivate: request.nextUrl.searchParams.get("private") === "1" }), { headers: { "Cache-Control": "no-store" } });
}
