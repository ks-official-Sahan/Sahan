import type { LimitResult, LimitRule } from "@sahan-sac/auth-kit/cache/ratelimit";

/**
 * Rate-limit headers for one caller's answer (IETF draft
 * `draft-ietf-httpapi-ratelimit-headers`, plus the widely read `Retry-After`
 * on a refusal), so a client can pace itself instead of finding the limit by
 * hitting it.
 *
 * Only for `no-store` responses: on a `public, s-maxage` answer the CDN would
 * replay one caller's remaining count to everyone.
 */
export function rateLimitHeaders(rule: LimitRule, result: LimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "RateLimit-Policy": `${rule.max};w=${rule.windowSeconds}`,
    "RateLimit-Limit": String(rule.max),
    "RateLimit-Remaining": String(Math.max(0, result.remaining)),
    "RateLimit-Reset": String(Math.max(0, result.resetSeconds)),
  };
  if (!result.ok) headers["Retry-After"] = String(Math.max(1, result.resetSeconds));
  return headers;
}

const REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * The caller's `X-Request-Id` when it is a sane token, otherwise a new one, so
 * a support question and the server log can name the same request. An
 * oversized or odd value is replaced, never echoed, so it cannot inject into
 * logs or headers.
 */
export function requestId(headers: Headers): string {
  const incoming = headers.get("x-request-id");
  return incoming && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
}
