import { createHmac } from "node:crypto";

import { constantTimeEqual } from "@sahan-sac/auth-kit/login-unlock";

// Names the conversation this browser started, so a lead sent from the chat's
// form can be linked to it. The conversation id is chosen by the client and
// proves nothing on its own; this signed cookie does. Its MAC prefix differs
// from chat-kit's visitor cookie, so neither can stand in for the other.
// shortcut: one conversation per browser, so with the chat open in two tabs a
// lead links to the newest one. Hold a list here if that ever matters.
export const CHAT_CONVERSATION_COOKIE = "sahan_chat_conv";

const mac = (sessionId: string, secret: string): string => createHmac("sha256", secret).update(`chat-conversation:v1:${sessionId}`).digest("base64url");

export function signConversationCookie(sessionId: string, secret: string): string {
  return `${sessionId}.${mac(sessionId, secret)}`;
}

/** The conversation's session id when the signature is valid, else null. */
export function verifyConversationCookie(value: string | undefined, secret: string): string | null {
  const match = /^([A-Za-z0-9_-]{8,128})\.([A-Za-z0-9_-]{43})$/.exec(value ?? "");
  return match && constantTimeEqual(match[2], mac(match[1], secret)) ? match[1] : null;
}

/** No maxAge: it ends with the browser session. The path keeps it off every other request. */
export const conversationCookieOptions = (production: boolean) => ({
  httpOnly: true,
  secure: production,
  sameSite: "lax" as const,
  path: "/api/chat",
});
