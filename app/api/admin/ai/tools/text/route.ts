import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { recordAiRun } from "@/lib/ai/activity/record";
import { keepRunning } from "@/lib/ai/keep-running";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { limit } from "@/lib/cache/ratelimit";
import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { sanitizeRich } from "@/lib/cms/rich-text";
import { keepSelectionMarkup } from "@/lib/cms/selection-html";
import { checkOrigin } from "@/lib/security/check-origin";
import { realBlogDeps } from "@sahan-sac/blog-kit/deps";
import { blogSiteWithGuidance } from "@/lib/ai/context";
import { aiForPost, NO_PRIVATE_PROVIDER } from "@/lib/blog/sources/private";
import { improveText, MAX_AROUND_LENGTH, MAX_SELECTION_LENGTH, TEXT_TOOLS } from "@sahan-sac/blog-kit/tools";
import { WRITING_TONES } from "@sahan-sac/blog-kit/outline";

// POST /api/admin/ai/tools/text. Requires generateAI, rate limited per user
// (ai:text:user: one short call, like SEO or a draft). Body: { tool, tone?,
// html, before?, after?, postId? }, untrusted text from the open editor. Returns a
// replacement for the selection; it reads and changes no post.

// This route may run 60 s; the AI chain stops at 50 s.
export const maxDuration = 60;

const bodySchema = z.object({
  tool: z.enum(TEXT_TOOLS),
  tone: z.enum(WRITING_TONES).optional(),
  // The editor's own link attributes are dropped below, before the real limit is checked.
  html: z.string().min(1).max(MAX_SELECTION_LENGTH * 4),
  before: z.string().max(MAX_AROUND_LENGTH).optional(),
  after: z.string().max(MAX_AROUND_LENGTH).optional(),
  /** The saved post the text belongs to: decides which Providers may read it. */
  postId: z.string().max(64).optional(),
});

const NO_STORE = { "Cache-Control": "no-store" };
const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE });
const forbidden = () => new NextResponse(null, { status: 403, headers: NO_STORE });
const badRequest = (error: string) => NextResponse.json({ ok: false, error }, { status: 400, headers: NO_STORE });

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

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  const html = parsed.success ? sanitizeRich(parsed.data.html) : "";
  if (!parsed.success || !html || html.length > MAX_SELECTION_LENGTH) {
    return badRequest(`Select some text, up to about ${MAX_SELECTION_LENGTH.toLocaleString("en")} characters.`);
  }

  const { postId, ...input } = parsed.data;
  const ai = await aiForPost(postId, realBlogDeps(runtime.providers, await blogSiteWithGuidance(), recordAiRun, runtime.reserve));
  if (!ai) return NextResponse.json({ ok: false, error: NO_PRIVATE_PROVIDER }, { status: 409, headers: NO_STORE });

  const result = await keepRunning(
    improveText({ ...input, html }, { clean: (reply) => keepSelectionMarkup(html, reply), signal: request.signal }, ai)
  );
  return NextResponse.json(result, { status: result.ok ? 200 : 502, headers: NO_STORE });
}
