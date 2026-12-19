import { randomBytes } from "node:crypto";

import { signWebhook, verifyWebhook } from "@/lib/webhooks/signature";

// Request signing for /api/github/v1. The caller sends its public key id and
// `t=<unix seconds>,v1=<hex>`, where v1 is HMAC-SHA256 with its secret over
// `${t}.${canonical}` and canonical is `METHOD\npath\nsorted query`. The secret
// never travels; a signature older than 5 minutes fails. Same scheme as the
// outgoing webhooks (lib/webhooks/signature.ts). Recipe: docs/headless-api.md.

export const KEY_HEADER = "X-Sahan-Key";
export const SIGNATURE_HEADER = "X-Sahan-Signature";

export function canonicalRequest(method: string, pathname: string, search: URLSearchParams): string {
  const query = [...search.entries()]
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return `${method.toUpperCase()}\n${pathname}\n${query}`;
}

export function signRequest(secret: string, canonical: string, timestampS: number): string {
  return signWebhook(secret, canonical, timestampS);
}

export function verifyRequest(secret: string, canonical: string, header: string | null, nowS?: number): boolean {
  return verifyWebhook(secret, canonical, header, nowS);
}

/** How long a rotated-out secret stays valid when the owner rotates with an overlap. */
export const ROTATION_OVERLAP_MS = 24 * 3600 * 1000;

/**
 * Verifies against the client's current secret, then against the rotated-out
 * one while its overlap runs. `previous` is opened lazily, so a request signed
 * with the current secret never touches it.
 */
export function verifyWithOverlap(
  current: string,
  previous: { open: () => string; until: Date } | null,
  canonical: string,
  header: string | null,
  nowMs: number
): boolean {
  const nowS = Math.floor(nowMs / 1000);
  if (verifyRequest(current, canonical, header, nowS)) return true;
  if (!previous || previous.until.getTime() <= nowMs) return false;
  return verifyRequest(previous.open(), canonical, header, nowS);
}

/** Public key ids: "ak_" and 16 base64url characters. Anything else is rejected before a database read. */
export const KEY_ID_PATTERN = /^ak_[A-Za-z0-9_-]{16}$/;

/** A new client's public key id and its secret (shown once, stored sealed). */
export function newApiCredentials(): { keyId: string; secret: string } {
  return { keyId: `ak_${randomBytes(12).toString("base64url")}`, secret: `ask_${randomBytes(32).toString("base64url")}` };
}
