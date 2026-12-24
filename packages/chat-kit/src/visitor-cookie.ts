import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Anonymous-visitor cookie. It proves which visitor received a reply, so only
// they can rate it, and it is /api/chat's rate limiting fallback
// when the caller's IP cannot be determined (R22: no TRUSTED_PROXY_HOPS, or
// off Vercel — every caller then shares UNKNOWN_IP, and the per-session limit
// alone would let one visitor open unlimited sessions for free by rotating
// sessionId). The cookie carries a random id and its own HMAC, signed with a
// secret only this server holds (passed in by the caller, per the app's
// "secrets are parameters" rule), so a client can discard the cookie to get a
// new id but cannot forge or predict one.

/** A default name; an app may use its own (the value format is what matters). */
export const CHAT_VISITOR_COOKIE = "chat_vid";
const ID_BYTES = 16;
/** `<id>.<hmac>`, generous enough for the base64url id and a SHA-256 HMAC. */
const MAX_COOKIE_LENGTH = 256;

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Compares through SHA-256 digests, so the length of either value never leaks. */
function constantTimeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

function mac(id: string, secret: string): string {
  return createHmac("sha256", secret).update(`chat-visitor:v1:${id}`).digest("base64url");
}

export function newChatVisitorId(): string {
  return randomBytes(ID_BYTES).toString("base64url");
}

export function signChatVisitorId(id: string, secret: string): string {
  return `${id}.${mac(id, secret)}`;
}

/** Returns the visitor id when the cookie's signature is valid, else null. */
export function verifyChatVisitorCookie(value: string | null | undefined, secret: string): string | null {
  if (!value || value.length > MAX_COOKIE_LENGTH) return null;
  const dot = value.indexOf(".");
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || sig.length === 0) return null;
  if (!constantTimeEqual(sig, mac(id, secret))) return null;
  return id;
}

function replyMac(messageId: string, visitorId: string, secret: string): string {
  return createHmac("sha256", secret).update(`chat-reply:v1:${visitorId}:${messageId}`).digest("base64url");
}

/**
 * The reply id a visitor gets back: `<message id>.<hmac>`, bound to the visitor
 * who received the reply. A conversation id is chosen by the client, so it
 * proves nothing; this does.
 */
export function signChatReplyId(messageId: string, visitorId: string, secret: string): string {
  return `${messageId}.${replyMac(messageId, visitorId, secret)}`;
}

/** The message id when this visitor was given this reply, else null. */
export function verifyChatReplyId(value: string, visitorId: string, secret: string): string | null {
  if (value.length > MAX_COOKIE_LENGTH) return null;
  const match = /^([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]+)$/.exec(value);
  if (!match || !constantTimeEqual(match[2], replyMac(match[1], visitorId, secret))) return null;
  return match[1];
}

export function chatVisitorCookieOptions(production: boolean) {
  return {
    httpOnly: true,
    secure: production,
    sameSite: "lax" as const,
    path: "/",
    // A long-lived per-visitor identifier, not a session: 180 days.
    maxAge: 60 * 60 * 24 * 180,
  };
}
