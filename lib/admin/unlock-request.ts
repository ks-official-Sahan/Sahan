import "server-only";

import { cookies } from "next/headers";

import { loginUnlockEnabled, unlockKeysFromEnv, verifyKnownBrowserCookie } from "@sahan-sac/auth-kit/login-unlock";
import { hasValidUnlock as packageHasValidUnlock } from "@sahan-sac/auth-kit/unlock-request";

import { KNOWN_BROWSER_COOKIE, UNLOCK_COOKIE } from "@/lib/admin/login-unlock";

/**
 * Does this request carry a valid unlock cookie, or a known-browser cookie? Kept as a zero-argument
 * wrapper (the package's own `hasValidUnlock` now takes `keys`/`cookieName`
 * as parameters instead of reading them itself) so every existing call site
 * keeps working unchanged. Always true when the gate is off
 * (ADMIN_LOGIN_UNLOCK_SECRET unset).
 */
export async function hasValidUnlock(): Promise<boolean> {
  if (!loginUnlockEnabled()) return true;
  const keys = unlockKeysFromEnv();
  if (await packageHasValidUnlock(keys, UNLOCK_COOKIE)) return true;
  // A browser that held a live session in the last 30 days sees the form too.
  return keys !== null && verifyKnownBrowserCookie((await cookies()).get(KNOWN_BROWSER_COOKIE)?.value, Date.now(), keys);
}
