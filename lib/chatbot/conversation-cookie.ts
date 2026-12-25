import { createHmac } from "node:crypto";

import { constantTimeEqual } from "@sahan-sac/auth-kit/login-unlock";

// Names the conversations this browser started, newest first, so only it can
// continue them and a lead sent from the chat's form can be linked to one. The
// conversation id is chosen by the client and proves nothing on its own; this signed cookie does. Its MAC prefix differs
// from chat-kit's visitor cookie, so neither can stand in for the other.
// Each tab has its own conversation. shortcut: with two tabs a lead links to the
// newest one, and the oldest of more than MAX_CONVERSATIONS can no longer be continued.
export const CHAT_CONVERSATION_COOKIE = "sahan_chat_conv";
const MAX_CONVERSATIONS = 5;
const SEPARATOR = "~";

const mac = (sessionId: string, secret: string): string => createHmac("sha256", secret).update(`chat-conversation:v1:${sessionId}`).digest("base64url");

/** The cookie for a conversation this browser starts now; `current` is the cookie it sent. */
export function signConversationCookie(sessionId: string, secret: string, current?: string): string {
  const others = ownedConversations(current, secret).filter((id) => id !== sessionId);
  return [sessionId, ...others].slice(0, MAX_CONVERSATIONS).map((id) => `${id}.${mac(id, secret)}`).join(SEPARATOR);
}

/** The session ids with a valid signature, newest first. */
export function ownedConversations(value: string | undefined, secret: string): string[] {
  return (value ?? "").split(SEPARATOR, MAX_CONVERSATIONS).flatMap((entry) => {
    const match = /^([A-Za-z0-9_-]{8,128})\.([A-Za-z0-9_-]{43})$/.exec(entry);
    return match && constantTimeEqual(match[2], mac(match[1], secret)) ? [match[1]] : [];
  });
}

/** The newest conversation, or null when the cookie proves none. */
export function verifyConversationCookie(value: string | undefined, secret: string): string | null {
  return ownedConversations(value, secret)[0] ?? null;
}

/** No maxAge: it ends with the browser session. The path keeps it off every other request. */
export const conversationCookieOptions = (production: boolean) => ({
  httpOnly: true,
  secure: production,
  sameSite: "lax" as const,
  path: "/api/chat",
});
