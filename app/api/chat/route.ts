import { createHash, createHmac, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { sharedAiHealth } from "@sahan-sac/ai-core/providers";
import { runChat } from "@sahan-sac/chat-kit/handler";
import { replyFacts } from "@sahan-sac/chat-kit/retrieve";
import { streamChat } from "@sahan-sac/chat-kit/stream";
import { CHAT_STREAM_TYPE } from "@sahan-sac/chat-kit/types";
import {
  newChatVisitorId,
  signChatReplyId,
  signChatVisitorId,
  verifyChatVisitorCookie,
} from "@sahan-sac/chat-kit/visitor-cookie";

import { recordAiRun } from "@/lib/ai/activity/record";
import { chatSwitchedOn } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { chatSiteWithGuidance } from "@/lib/ai/context";
import { limit } from "@/lib/cache/ratelimit";
import { CHAT_VISITOR_COOKIE } from "@/lib/chatbot/conversation";
import { signConversationCookie } from "@/lib/chatbot/conversation-cookie";
import { getKnowledge, type ChatKnowledge } from "@/lib/chatbot/knowledge";
import { prismaChatStore as store, upsertSession } from "@/lib/chatbot/session";
import { withChatHeaders } from "@/lib/chatbot/response";
import { streamReply } from "@/lib/chatbot/stream-response";
import { getEnv } from "@/lib/env";
import { siteOrigins, siteUrl } from "@/lib/site-url";
import { log } from "@/lib/log";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { isAllowedOrigin } from "@/lib/security/origin";
import { readBodyText } from "@/lib/security/read-body";
import { CONTACT_FALLBACK, claimDailyReply } from "@/lib/chatbot/daily-limit";
import { getSettingDefault, type ChatbotConfig } from "@/lib/settings/schema";
import { getPublicSettings } from "@/lib/settings/service";

// The provider chain stops at 20 s (chat-kit CHAT_BUDGETS.deadlineMs); leave room for the
// session writes. Vercel Hobby's default can be shorter than that.
export const maxDuration = 30;

function hashIp(ip: string, secret: string): string {
  return createHmac("sha256", secret).update(ip).digest("hex");
}

// sessionId is a client-generated opaque id (see @sahan-sac/chat-kit/adapter) —
// not a secret, just a grouping key — hence the character class rather than
// a specific format. message is what the visitor typed.
const chatRequestSchema = z.object({
  sessionId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,128}$/, "sessionId must be 8-128 characters of letters, digits, - or _"),
  message: z.string().trim().min(1, "message is required").max(1000, "message is too long"),
});

export async function POST(request: NextRequest) {
  const env = getEnv();
  const h = await headers();

  // A visitor cookie may need to be (re)issued below when the caller's IP is
  // unknown; every response this handler returns goes through finish()
  // so that cookie always makes it onto the response, not just the success path.
  let freshVisitorCookie: string | undefined;
  // Set when this request starts a conversation (lib/chatbot/conversation-cookie.ts).
  let conversationCookie: string | undefined;
  const jsonResponse = (body: unknown, init: ResponseInit = {}) => finish(NextResponse.json(body, init));
  const finish = (response: NextResponse) =>
    withChatHeaders(response, { visitor: freshVisitorCookie, conversation: conversationCookie }, process.env.NODE_ENV === "production");

  // Content-Type check
  const contentType = h.get("content-type");
  if (!contentType?.includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  // Body size limit (8 KB), enforced while reading
  const bodyText = await readBodyText(request, 8 * 1024);
  if (bodyText === null) {
    return jsonResponse({ error: "Request body too large" }, { status: 413 });
  }

  // Origin check
  const origin = h.get("origin");
  if (!isAllowedOrigin(origin, { hosts: [h.get("host")], extraOrigins: siteOrigins() })) {
    return jsonResponse({ error: "Forbidden" }, { status: 403 });
  }

  const ip = clientIp(h);
  const knownIp = ip === UNKNOWN_IP ? null : ip;
  // Stored with the chat session only when a secret keys the hash.
  const ipHash = knownIp && env.INTERNAL_SIGNING_SECRET ? hashIp(knownIp, env.INTERNAL_SIGNING_SECRET) : undefined;

  // Per-IP limit (20 per 10 minutes) when the IP is known. When it is not
  // (R22: no TRUSTED_PROXY_HOPS, or off Vercel — every caller then shares
  // UNKNOWN_IP), a bare per-session limit alone would let one visitor open
  // unlimited sessions for free by rotating sessionId, so a signed,
  // HttpOnly cookie carrying a random visitor id stands in for the IP: a
  // valid cookie is rate-limited on the same chat:ip bucket, keyed by the
  // visitor id instead of the IP hash. A missing or invalid cookie gets a
  // fresh id and a stricter budget — there is no dedicated "chat:anon"
  // bucket (adding one needs an edit to
  // packages/auth-kit/src/cache/ratelimit.ts, off limits here), so this
  // reuses chat:session's tighter per-minute limit, keyed by the new
  // visitor id, for that first cookie-less request only.
  let visitorId = env.INTERNAL_SIGNING_SECRET
    ? verifyChatVisitorCookie(request.cookies.get(CHAT_VISITOR_COOKIE)?.value, env.INTERNAL_SIGNING_SECRET)
    : null;
  if (knownIp) {
    const ipLimit = await limit("chat:ip", createHash("sha256").update(knownIp).digest("hex").slice(0, 32));
    if (!ipLimit.ok) {
      return jsonResponse(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(ipLimit.resetSeconds) } }
      );
    }
  } else if (env.INTERNAL_SIGNING_SECRET) {
    if (visitorId) {
      const visitorLimit = await limit("chat:ip", visitorId);
      if (!visitorLimit.ok) {
        return jsonResponse(
          { error: "Too many requests" },
          { status: 429, headers: { "Retry-After": String(visitorLimit.resetSeconds) } }
        );
      }
    } else {
      visitorId = newChatVisitorId();
      freshVisitorCookie = signChatVisitorId(visitorId, env.INTERNAL_SIGNING_SECRET);
      const freshLimit = await limit("chat:session", visitorId);
      if (!freshLimit.ok) {
        return jsonResponse(
          { error: "Too many requests" },
          { status: 429, headers: { "Retry-After": String(freshLimit.resetSeconds) } }
        );
      }
    }
  }

  // Parse request
  let data: unknown;
  try {
    data = JSON.parse(bodyText);
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsedBody = chatRequestSchema.safeParse(data);
  if (!parsedBody.success) {
    return jsonResponse({ error: "Invalid request" }, { status: 400 });
  }
  const chatReq = parsedBody.data;

  // Rate limit by session (per minute, 6 messages)
  const sessionLimit = await limit("chat:session", chatReq.sessionId);
  if (!sessionLimit.ok) {
    return jsonResponse(
      { error: "Too many messages in this session" },
      { status: 429, headers: { "Retry-After": String(sessionLimit.resetSeconds) } }
    );
  }

  // The runtime is read once, here, after every cheap check: an anonymous caller
  // cannot cause a configuration read without passing them. The stored chatbot
  // settings are read in the try block below, after the same checks.
  const runtime = await loadAiRuntime("chat");

  const t0 = Date.now();
  try {
    // Stored settings with safe fallbacks (the chatbot switch replaces the two flags once it is saved).
    let featureChatbotEnabled = true;
    let chatbotConfig: ChatbotConfig = getSettingDefault("chatbot.config");

    try {
      const settings = await getPublicSettings();
      const features = settings?.features as { chatbotEnabled?: boolean } | undefined;
      if (features && typeof features.chatbotEnabled === "boolean") {
        featureChatbotEnabled = features.chatbotEnabled;
      }
      if (settings?.["chatbot.config"]) {
        chatbotConfig = { ...chatbotConfig, ...(settings["chatbot.config"] as Partial<ChatbotConfig>) };
      }
    } catch (err) {
      log.warn("Failed to load settings in chat route, proceeding with defaults", { error: String(err) });
    }

    if (!chatSwitchedOn(runtime, { featureChatbotEnabled, chatbotConfigEnabled: chatbotConfig.enabled }, env)) {
      return jsonResponse({ error: "Chatbot is not available" }, { status: 503 });
    }
    // The daily count is raised only when a provider could answer, and before anything is stored or asked.
    if (runtime.providers.length === 0 || !(await claimDailyReply(chatbotConfig.dailyReplyLimit))) {
      return jsonResponse(CONTACT_FALLBACK, { status: 503 });
    }

    // Reads run together; history is taken before this turn is stored.
    let history: { role: string; content: string }[] = [];
    let knowledge: ChatKnowledge | null = null;
    try {
      const recent = store.getRecentMessages(chatReq.sessionId, 10).catch(() => []);
      const [hist, kn] = await Promise.all([
        recent,
        recent.then((turns) => getKnowledge(chatReq.message, turns)).catch((err) => {
          log.warn("Failed to read the Knowledge for chat", { error: String(err) });
          return null;
        }),
        upsertSession({ sessionId: chatReq.sessionId, ipHash, userAgent: h.get("user-agent") || undefined }).then((session) => {
          // Only a new conversation is signed: posting to someone else's id must not hand over its cookie.
          if (session.messagesCount === 0 && env.INTERNAL_SIGNING_SECRET) {
            conversationCookie = signConversationCookie(chatReq.sessionId, env.INTERNAL_SIGNING_SECRET);
          }
        }).catch((err) => {
          log.warn("Failed to upsert chat session", { error: String(err) });
          return null;
        }),
      ]);
      history = hist;
      knowledge = kn;
    } catch (err) {
      log.warn("Failed gathering session/knowledge context for chat", { error: String(err) });
    }

    const storedUserMessage = store.addMessage({ sessionId: chatReq.sessionId, role: "user", content: chatReq.message }).catch((error) =>
      log.warn("Failed to store chat message", { error: String(error) })
    );

    // The reply's id is made before the reply, so the visitor gets it before the row is written.
    // It is signed for this visitor: only they can rate the reply (/api/chat/rating).
    const replyMessageId = randomUUID();
    let replyId: string | undefined;
    if (env.INTERNAL_SIGNING_SECRET) {
      if (!visitorId) {
        visitorId = newChatVisitorId();
        freshVisitorCookie = signChatVisitorId(visitorId, env.INTERNAL_SIGNING_SECRET);
      }
      replyId = signChatReplyId(replyMessageId, visitorId, env.INTERNAL_SIGNING_SECRET);
    }

    const started = Date.now();
    const input = {
      message: chatReq.message,
      history,
      knowledge: knowledge?.text,
      config: chatbotConfig,
      site: await chatSiteWithGuidance(),
      siteHostname: new URL(await siteUrl()).hostname,
      extraHosts: ["wa.me", "t.me"],
    };
    const deps = { providers: runtime.providers, health: sharedAiHealth, logger: log, record: recordAiRun, reserve: runtime.reserve };
    const factsOf = (reply: string) => replyFacts(knowledge ?? { parts: [], matched: null }, reply, chatReq.message);
    // The transcript is written after the response.
    const storeReply = async (reply: { text: string; tokens: number; latencyMs: number; provider: string; model?: string }) => {
      try {
        await storedUserMessage;
        await store.addMessage({
          id: replyMessageId,
          sessionId: chatReq.sessionId,
          role: "assistant",
          content: reply.text,
          tokens: reply.tokens,
          latencyMs: reply.latencyMs,
          provider: reply.provider,
          model: reply.model,
          ...factsOf(reply.text),
          search: knowledge?.search,
          searchNote: knowledge?.searchNote,
        });
      } catch (error) {
        log.warn("Failed to store chat transcript", { error: String(error) });
      }
    };

    if (h.get("accept")?.includes(CHAT_STREAM_TYPE)) {
      const { body, finished } = streamReply((visitor) => streamChat(input, { ...deps, ...visitor }), request.signal, CONTACT_FALLBACK.error, (reply) => ({ sources: factsOf(reply).sources, ...(replyId ? { replyId } : {}) }));
      // Registered before the response, so the work after a visitor leaves (transcript, request log) still completes.
      after(async () => {
        const result = await finished;
        if (result.ok) await storeReply(result);
        else if (result.errorClass !== "aborted") log.warn("AI service failed for chat", { error: result.errorClass });
      });
      // X-Accel-Buffering: a proxy such as nginx would otherwise hold the sentences back.
      return finish(new NextResponse(body, { headers: { "Content-Type": CHAT_STREAM_TYPE, "X-Accel-Buffering": "no" } }));
    }

    const run = runChat(input, { ...deps, signal: request.signal });
    // vercel.json lets a visitor who leaves end this function: this keeps it until the run is recorded.
    after(run.then(() => storedUserMessage, () => storedUserMessage));
    const result = await run;

    if (!result.ok) {
      log.warn("AI service failed for chat", { error: result.errorClass });
      return jsonResponse(CONTACT_FALLBACK, { status: 503 });
    }
    const { text: filteredResponse, latencyMs } = result;

    // The visitor gets the reply now.
    after(() => storeReply(result));

    // Phase timings for monitoring (no content, no identifiers).
    const serverTiming = `prep;dur=${started - t0}, ai;dur=${latencyMs};desc="${result.provider}", total;dur=${Date.now() - t0}`;
    return jsonResponse(
      { response: filteredResponse, sessionId: chatReq.sessionId, sources: factsOf(filteredResponse).sources, ...(replyId ? { replyId } : {}) },
      { headers: { "Server-Timing": serverTiming, "Cache-Control": "no-store" } }
    );
  } catch (error) {
    log.error("Chat API error", { error: String(error) });
    return jsonResponse({ error: "Internal server error" }, { status: 500 });
  }
}
