import "server-only";

import { headers } from "next/headers";

import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { turnstileHostnames, turnstileSecretFor, verifyTurnstile, type TurnstileResult } from "@/lib/security/turnstile";
import { siteOrigins } from "@/lib/site-url";

// Resolves the Turnstile secret, hostname allow-list and client IP once per
// request for the pure verifyTurnstile, so the contact route and the admin
// auth actions share one configuration.

/**
 * Admin sign-in and password reset enforce Turnstile only while a secret is
 * configured: unlike the contact form they have no fallback channel, so a
 * missing secret must not lock every admin out. Once on, it fails closed.
 */
export const turnstileEnabled = (): boolean => Boolean(getEnv().TURNSTILE_SECRET);

/** Fails closed; logs the reason (never the token) on rejection. */
export async function checkTurnstile(token: unknown, action: string): Promise<TurnstileResult> {
  const env = getEnv();
  const hostnames = turnstileHostnames(env.TURNSTILE_HOSTNAMES, siteOrigins());
  // Local dev runs on localhost; production allow-lists never include it.
  if (process.env.NODE_ENV !== "production") hostnames.push("localhost");
  const ip = clientIp(await headers());
  const result = await verifyTurnstile({
    token,
    secret: turnstileSecretFor(env.TURNSTILE_SECRET),
    action,
    hostnames,
    remoteip: ip === UNKNOWN_IP ? undefined : ip,
  });
  if (!result.ok) log.warn("turnstile rejected", { action, reason: result.reason });
  return result;
}
