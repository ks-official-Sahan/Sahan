import { NextResponse, type NextRequest } from "next/server";

import { rateLimitedResponse } from "@/lib/admin/rate-limited";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { limit } from "@/lib/cache/ratelimit";
import { playgroundRequestSchema, runPlayground } from "@/lib/chatbot/playground";
import { livePlaygroundDeps } from "@/lib/chatbot/playground-live";
import { log } from "@/lib/log";
import { checkOrigin } from "@/lib/security/check-origin";
import { readBodyText } from "@/lib/security/read-body";

// POST /api/admin/ai/playground. Requires manageChatbot. Answers one question
// with the settings in the request, which nobody saved: a typed question, a
// saved test question or one attack question. One question per request, so a
// full run never meets the function time limit.

// One reply stops at 20 s (chat-kit CHAT_BUDGETS.deadlineMs); Vercel Hobby allows at most 60 s.
export const maxDuration = 60;

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const notFound = () => reply({ error: "Not found" }, 404);

export async function POST(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword) return notFound();
  if (!hasPermission(user, "manageChatbot")) return notFound();

  if (!checkOrigin(request.headers, request)) return reply({ error: "Forbidden" }, 403);

  const limited = await limit("ai:playground:user", user.id);
  if (!limited.ok) return rateLimitedResponse(limited.resetSeconds, "Playground");

  const body = await readBodyText(request, 128 * 1024);
  if (body === null) return reply({ error: "Request body too large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return reply({ error: "Invalid JSON" }, 400);
  }
  const parsed = playgroundRequestSchema.safeParse(data);
  if (!parsed.success) return reply({ error: "Invalid request" }, 400);

  // The chatbot's switch is not asked: the team tries it before visitors get it.
  const runtime = await loadAiRuntime("chat");
  if (runtime.providers.length === 0) return reply({ error: "No AI Provider is ready for the chatbot. Set one up under Providers." }, 503);

  try {
    const outcome = await runPlayground(parsed.data, livePlaygroundDeps(runtime, user));
    if (outcome.ok) return reply(outcome);
    return reply({ error: outcome.error, fieldErrors: outcome.fieldErrors }, outcome.status);
  } catch (error) {
    log.error("playground run failed", { error: String(error) });
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }
}
