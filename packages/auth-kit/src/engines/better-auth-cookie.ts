import type { CookieRequest, SessionCookieCheck } from "./types";

// Better Auth's session cookies, without importing Better Auth: proxy.ts loads
// this on every request.

/** Better Auth's signed copy of the session (the cookie cache), next to the session cookie. */
export const sessionDataCookie = (sessionCookieName: string) => `${sessionCookieName}_data`;

const HMAC = { name: "HMAC", hash: "SHA-256" } as const;

/**
 * Is `value` a `token.signature` pair made with `key`? The signature is the base64 HMAC-SHA256
 * of the token, as Better Auth signs its cookies (better-call's signCookieValue). `verify`
 * compares in constant time.
 */
// The key's type is inferred: a consumer without the DOM library has no global `CryptoKey` name.
async function signedBy(value: string, key: ReturnType<typeof crypto.subtle.importKey>): Promise<boolean> {
  try {
    // A NextRequest gives the decoded value; a plain cookie header still has `%3D` for `=`.
    const raw = value.includes("%") ? decodeURIComponent(value) : value;
    const dot = raw.lastIndexOf(".");
    const signature = raw.slice(dot + 1);
    if (dot < 1 || signature.length !== 44 || !signature.endsWith("=")) return false;
    const bytes = Uint8Array.from(atob(signature), (char) => char.charCodeAt(0));
    return await crypto.subtle.verify(HMAC, await key, bytes, new TextEncoder().encode(raw.slice(0, dot)));
  } catch {
    return false;
  }
}

export function createSessionCookieCheck(options: { cookieName: string; secret?: string }): SessionCookieCheck {
  const key = options.secret ? crypto.subtle.importKey("raw", new TextEncoder().encode(options.secret), HMAC, false, ["verify"]) : null;
  // A rejected import must not become an unhandled rejection at load; signedBy() catches it per request.
  key?.catch(() => {});
  return {
    sessionCookies: [options.cookieName, sessionDataCookie(options.cookieName)],
    // With the secret: only a cookie this server signed, so a made-up one never passes for a
    // session. The token itself stays opaque; the data access layer looks it up. Without the
    // secret, presence is all that can be checked.
    hasSessionCookie: async (request: CookieRequest) => {
      const value = request.cookies.get(options.cookieName)?.value;
      if (!value) return false;
      return key ? signedBy(value, key) : true;
    },
  };
}

export type * from "./types";
