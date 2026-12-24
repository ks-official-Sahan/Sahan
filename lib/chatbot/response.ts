import type { NextResponse } from "next/server";
import { chatVisitorCookieOptions } from "@sahan-sac/chat-kit/visitor-cookie";

import { CHAT_VISITOR_COOKIE } from "./conversation";
import { CHAT_CONVERSATION_COOKIE, conversationCookieOptions } from "./conversation-cookie";

/** What every /api/chat answer carries, JSON or streamed: no caching, and the signed cookies this request made. */
export function withChatHeaders<T extends NextResponse>(response: T, cookies: { visitor?: string; conversation?: string }, production: boolean): T {
  response.headers.set("Cache-Control", "private, no-cache, no-store, max-age=0, must-revalidate");
  if (cookies.visitor) response.cookies.set(CHAT_VISITOR_COOKIE, cookies.visitor, chatVisitorCookieOptions(production));
  if (cookies.conversation) response.cookies.set(CHAT_CONVERSATION_COOKIE, cookies.conversation, conversationCookieOptions(production));
  return response;
}
