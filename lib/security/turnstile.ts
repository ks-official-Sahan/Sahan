// Cloudflare Turnstile server-side check. Pure: the secret and the hostname
// allow-list are parameters (resolved once by the caller from env), and fetch
// is injectable so the check is unit-testable without the network.
// No "server-only" import, so the node:test runner can load it.

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
// Actions each widget sends; the server requires the same one back, so a token
// solved on one form cannot be replayed on another.
export const TURNSTILE_CONTACT_ACTION = "contact";
export const TURNSTILE_FEEDBACK_ACTION = "feedback";
export const TURNSTILE_PRIVACY_ACTION = "privacy-request";
export const TURNSTILE_SIGN_IN_ACTION = "admin-sign-in";
export const TURNSTILE_RESET_ACTION = "admin-reset";
export const TURNSTILE_UNLOCK_ACTION = "admin-unlock";
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
/**
 * `next dev` uses Cloudflare's published always-pass pair: the live key
 * challenges localhost and phone emulation on every load. Never in a build:
 * NODE_ENV is "production" there. Setting NEXT_PUBLIC_TURNSTILE_SITE_KEY turns
 * this off, to try the real check locally.
 */
const DEV_TEST_KEYS = process.env.NODE_ENV === "development" && !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const TEST_SECRET = "1x0000000000000000000000000000000AA";
/** Public sitekey of the site's widget (safe to ship; the secret stays server-side). */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || (DEV_TEST_KEYS ? "1x00000000000000000000AA" : "0x4AAAAAAGtb_ah8rV9vxqc2");
/** The secret that matches TURNSTILE_SITE_KEY. Unset stays unset: the check is off. */
export const turnstileSecretFor = (configured: string | undefined, testKeys = DEV_TEST_KEYS): string | undefined => (configured && testKeys ? TEST_SECRET : configured);

/** The narrowest box the "flexible" widget fits. In less it overflows, so use "compact" (150 x 140 px). */
export const TURNSTILE_FLEXIBLE_MIN_PX = 300;
/** Field name of the hidden input the widget adds to its form. */
export const TURNSTILE_FIELD = "cf-turnstile-response";
export const TURNSTILE_TOKEN_MAX = 2048;

export interface TurnstileCheck {
  token: unknown;
  secret: string | undefined;
  action: string;
  hostnames: readonly string[];
  remoteip?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Accept the test pair's answer, which names no action and the host example.com. */
  testKeys?: boolean;
}

export type TurnstileResult = { ok: true } | { ok: false; reason: string };

/** True when a failed check means Cloudflare could not be reached or answered 5xx, not that it refused the token. */
export const turnstileOutage = (result: TurnstileResult): boolean => !result.ok && (result.reason === "network" || /^http-5\d\d$/.test(result.reason));

/** Fails closed: any missing input, network error or mismatch is a rejection. */
export async function verifyTurnstile({
  token,
  secret,
  action,
  hostnames,
  remoteip,
  fetchImpl = fetch,
  timeoutMs = 5_000,
  testKeys = DEV_TEST_KEYS,
}: TurnstileCheck): Promise<TurnstileResult> {
  if (typeof token !== "string" || token === "" || token.length > TURNSTILE_TOKEN_MAX) {
    return { ok: false, reason: "bad-token" };
  }
  if (!secret) return { ok: false, reason: "no-secret" };
  if (hostnames.length === 0) return { ok: false, reason: "no-hostnames" };

  const body = new URLSearchParams({ secret, response: token });
  if (remoteip) body.set("remoteip", remoteip);

  // One retry when Cloudflare cannot be reached or answers 5xx. Both tries
  // carry the same idempotency key, so the single-use token is not spent by a
  // first try whose answer was lost.
  body.set("idempotency_key", crypto.randomUUID());
  try {
    let res: Response | undefined;
    for (let attempt = 0; attempt < 2 && !(res && res.status < 500); attempt += 1) {
      res = await fetchImpl(TURNSTILE_VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(timeoutMs) }).catch((error) => {
        if (attempt === 1) throw error;
        return undefined;
      });
    }
    if (!res) return { ok: false, reason: "network" };
    if (!res.ok) return { ok: false, reason: `http-${res.status}` };
    const data = (await res.json()) as {
      success?: unknown;
      action?: unknown;
      hostname?: unknown;
      "error-codes"?: unknown;
    };
    if (data.success !== true) {
      const codes = Array.isArray(data["error-codes"]) ? data["error-codes"].join(",") : "";
      return { ok: false, reason: `failed${codes ? `:${codes}` : ""}` };
    }
    if (testKeys && secret === TEST_SECRET) return { ok: true };
    if (data.action !== action) return { ok: false, reason: "action-mismatch" };
    if (typeof data.hostname !== "string" || !hostnames.includes(data.hostname.toLowerCase())) {
      return { ok: false, reason: "hostname-mismatch" };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "network" };
  }
}

/** Allow-list from TURNSTILE_HOSTNAMES, else the hostnames of the site's own origins. */
export function turnstileHostnames(configured: readonly string[], siteOrigins: readonly string[]): string[] {
  const source = configured.length ? configured : siteOrigins;
  const hosts = source.map((entry) => {
    try {
      return new URL(entry.includes("://") ? entry : `https://${entry}`).hostname;
    } catch {
      return "";
    }
  });
  return [...new Set(hosts.filter(Boolean))];
}
