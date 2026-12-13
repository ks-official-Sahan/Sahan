// Cloudflare Turnstile server-side check. Pure: the secret and the hostname
// allow-list are parameters (resolved once by the caller from env), and fetch
// is injectable so the check is unit-testable without the network.
// No "server-only" import, so the node:test runner can load it.

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
// Actions each widget sends; the server requires the same one back, so a token
// solved on one form cannot be replayed on another.
export const TURNSTILE_CONTACT_ACTION = "contact";
export const TURNSTILE_SIGN_IN_ACTION = "admin-sign-in";
export const TURNSTILE_RESET_ACTION = "admin-reset";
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
}

export type TurnstileResult = { ok: true } | { ok: false; reason: string };

/** Fails closed: any missing input, network error or mismatch is a rejection. */
export async function verifyTurnstile({
  token,
  secret,
  action,
  hostnames,
  remoteip,
  fetchImpl = fetch,
  timeoutMs = 10_000,
}: TurnstileCheck): Promise<TurnstileResult> {
  if (typeof token !== "string" || token === "" || token.length > TURNSTILE_TOKEN_MAX) {
    return { ok: false, reason: "bad-token" };
  }
  if (!secret) return { ok: false, reason: "no-secret" };
  if (hostnames.length === 0) return { ok: false, reason: "no-hostnames" };

  const body = new URLSearchParams({ secret, response: token });
  if (remoteip) body.set("remoteip", remoteip);

  try {
    const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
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
