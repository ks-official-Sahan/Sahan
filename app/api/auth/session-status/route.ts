import { NextResponse, type NextRequest } from "next/server";

import {
  KNOWN_BROWSER_COOKIE,
  knownBrowserCookieOptions,
  signKnownBrowserCookie,
  unlockKeysFromEnv,
  verifyKnownBrowserCookie,
} from "@/lib/admin/login-unlock";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { getSessionStatus } from "@/lib/auth/dal";

// The session heartbeat polls this every 30 seconds and when the tab regains
// focus (components/admin/shell/SessionHeartbeat). It answers from the same data
// access layer as every page, so a revoked session is seen here as soon as its
// 30 second state cache lapses, which is what makes an idle tab sign out
// (docs/plan/admin-cms-adr.md, section 6.3). No session data is returned.

const RENEW_AFTER_SECONDS = 24 * 60 * 60;

export async function GET(request: NextRequest) {
  // No cookie, no answer: a stranger gets the same bare 404 as for any unknown URL,
  // so this route does not point at an admin. The heartbeat reads 404 as ended.
  if (!request.cookies.has(SESSION_COOKIE)) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const status = await getSessionStatus();
    const response = NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
    // A live session, checked against the database, marks this browser as known for 30 days
    // (renewed daily), so the login page shows once the session ends.
    const keys = unlockKeysFromEnv();
    const now = Date.now();
    if (status.active && keys && !verifyKnownBrowserCookie(request.cookies.get(KNOWN_BROWSER_COOKIE)?.value, now, keys, RENEW_AFTER_SECONDS)) {
      response.cookies.set(KNOWN_BROWSER_COOKIE, signKnownBrowserCookie(now, keys), knownBrowserCookieOptions(process.env.NODE_ENV === "production"));
    }
    return response;
  } catch {
    // Database connection dropped or cold starting; answer 503 so heartbeat backs off and retries
    return new NextResponse(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
