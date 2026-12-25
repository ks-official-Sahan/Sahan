import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { verifyChatReplyId, verifyChatVisitorCookie } from "@sahan-sac/chat-kit/visitor-cookie";

import { limit } from "@/lib/cache/ratelimit";
import { CHAT_VISITOR_COOKIE } from "@/lib/chatbot/conversation";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { enqueue, outboxSizes, saver } from "@/lib/neon/outbox";
import { isAllowedOrigin } from "@/lib/security/origin";
import { readBodyText } from "@/lib/security/read-body";
import { siteOrigins } from "@/lib/site-url";

// A visitor rates a reply they received. The signed visitor cookie and the
// signed reply id must belong together; every other case, a deleted
// conversation included, gets the same not-found answer.

const ratingSchema = z.object({ replyId: z.string().max(256), rating: z.union([z.literal(1), z.literal(-1)]) });

function answer(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", ...extra } });
}

const notFound = () => answer({ error: "Not found" }, 404);

export async function POST(request: NextRequest) {
  const h = await headers();
  if (!h.get("content-type")?.includes("application/json")) return answer({ error: "Content-Type must be application/json" }, 415);
  if (!isAllowedOrigin(h.get("origin"), { hosts: [h.get("host")], extraOrigins: siteOrigins() })) return answer({ error: "Forbidden" }, 403);

  const secret = getEnv().INTERNAL_SIGNING_SECRET;
  const visitorId = secret ? verifyChatVisitorCookie(request.cookies.get(CHAT_VISITOR_COOKIE)?.value, secret) : null;
  if (!secret || !visitorId) return notFound();

  const allowed = await limit("chat:rating", visitorId);
  if (!allowed.ok) return answer({ error: "Too many requests" }, 429, { "Retry-After": String(allowed.resetSeconds) });

  const text = await readBodyText(request, 1024);
  if (text === null) return answer({ error: "Request body too large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return answer({ error: "Invalid JSON" }, 400);
  }
  const parsed = ratingSchema.safeParse(data);
  if (!parsed.success) return answer({ error: "Invalid request" }, 400);

  const messageId = verifyChatReplyId(parsed.data.replyId, visitorId, secret);
  if (!messageId) return notFound();
  const rate = ["chat", "rateReply", messageId, parsed.data.rating] as const;
  try {
    const saved = await saver("chat")([...rate]);
    // Queued, or the reply itself still waits in the queue: the rating follows it there.
    if (!saved || saved[0]) return answer({ rating: parsed.data.rating });
    if ((await outboxSizes())?.waiting && (await enqueue([[...rate]]))) return answer({ rating: parsed.data.rating });
    return notFound();
  } catch (error) {
    log.error("chat rating failed", { error: error instanceof Error ? error.message : String(error) });
    return answer({ error: "Could not save the rating" }, 500);
  }
}
