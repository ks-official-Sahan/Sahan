import {
  isUnlockSecret,
  loginUnlockEnabled,
  parseShortLink,
  resolveShortLink,
  signUnlockCookie,
  UNLOCK_QUERY,
  unlockCookieOptions,
  unlockKeysFromEnv,
  verifyTokenTag,
  verifyKnownBrowserCookie,
  verifyUnlockCookie,
  type ShortLink,
} from "@sahan-sac/auth-kit";
import { buildCsp, clientIp, generateNonce, isAllowedOrigin, isScannerPath, parseOriginList, shouldBlockAdminByAllowlist, UNKNOWN_IP } from "@sahan-sac/auth-kit/security";
import { NextResponse, type NextRequest } from "next/server";

import { cspRegion } from "@/lib/admin/csp-region";
import { KNOWN_BROWSER_COOKIE, UNLOCK_COOKIE } from "@/lib/admin/login-unlock";
import {
  UNLOCK_FAILED_COOKIE,
  UNLOCK_FAILED_MAX_AGE_SECONDS,
  UNLOCK_FORM_MAX_BYTES,
  unlockFailure,
  unlockFormHeaders,
  unlockFormHtml,
  unlockFormPath,
  type UnlockFailure,
} from "@/lib/admin/unlock-form";
import { TURNSTILE_FIELD, TURNSTILE_UNLOCK_ACTION, turnstileHostnames, turnstileOutage, turnstileSecretFor, verifyTurnstile } from "@/lib/security/turnstile";
import {
  bypassKeysFromEnv,
  BYPASS_COOKIE,
  BYPASS_QUERY,
  bypassCookieOptions,
  isMaintenanceExempt,
  isValidBypassSecret,
  signBypassCookie,
  verifyBypassCookie,
} from "@/lib/admin/maintenance-bypass";
import { CONFIRM_EMAIL_PATH, FORGOT_PASSWORD_PATH, LOCKED_PATH, LOGIN_PATH, SET_PASSWORD_PATH } from "@/lib/auth/constants";
import { authKit } from "@/lib/auth/kit-config";
import { hasSessionCookie } from "@/lib/auth/session-cookie";
import { previewRequestAllowed } from "@/lib/blog/preview-gate";
import { deriveShareKey } from "@/lib/blog/share-link";
import { limit } from "@/lib/cache/ratelimit";
import { feedbackInviteToken } from "@/lib/feedback/invite-path";
import { log } from "@/lib/log";
import { maintenancePageHtml, retryAfterSeconds, type MaintenanceNotice } from "@/lib/admin/maintenance-page";
import { adminHosts, type MediaHosts } from "@/lib/media/csp-hosts";
import { readKvSetting } from "@/lib/settings/kv";
import { splitList } from "@/lib/env-rules";
import { siteOriginsFromEnv } from "@/lib/site/active-url";
import { markdownPath, prefersMarkdown } from "@/lib/seo/markdown-negotiation";
import { shouldRedirectHost } from "@/lib/site/host-redirect";
import { activeUrlResolver } from "@/lib/site/resolver";
import { enforcedIpAllowlist } from "@/lib/settings/schema";

// Optimistic checks only: the proxy reads cookies and never the database. The
// data access layer (lib/auth/dal.ts) is the authority. Responsibilities 1, 2, 3, 4, 5
// and 6 of docs/plan/admin-cms-adr.md, section 4.5.

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PRODUCTION = process.env.NODE_ENV === "production";

const isAdminPage = (pathname: string) => pathname === "/admin" || pathname.startsWith("/admin/");
const isAdminApi = (pathname: string) => pathname === "/api/admin" || pathname.startsWith("/api/admin/");
const isCron = (pathname: string) => pathname === "/api/cron" || pathname.startsWith("/api/cron/");
const isApi = (pathname: string) => pathname === "/api" || pathname.startsWith("/api/");
// Provider callbacks (Resend, Brevo): server to server, no Origin header;
// each route authenticates its caller by signature or token.
const isSignedWebhook = (pathname: string) => pathname.startsWith("/api/webhooks/");

/** Same 404 as any unknown URL: the rewrite target matches no route. */
function locked(request: NextRequest): NextResponse {
  const response = NextResponse.rewrite(new URL(LOCKED_PATH, request.url));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function extraOrigins(): string[] {
  return parseOriginList(process.env.ADMIN_ALLOWED_ORIGINS);
}

/** Explicit config instead of environment-implicit trust (finding #15): the app's own authKit.trustProxy decides, not an ad hoc env read at each call site. */
function ip(request: NextRequest): string {
  return clientIp(request.headers, authKit.trustProxy);
}

/** The maintenance setting from the KV mirror while it is on; null when off, not set or unreadable. */
async function activeMaintenance(): Promise<MaintenanceNotice | null> {
  const setting = await readKvSetting("maintenance");
  return setting?.enabled ? setting : null;
}

/** Enforced IP allowlist from the KV mirror: empty when switched off, not set or unreadable (fail-open, see step 5). */
async function getIpAllowlist(): Promise<string[]> {
  return enforcedIpAllowlist(await readKvSetting("security.ipAllowlist"));
}

/** The maintenance page (503), with the saved reason and expected end time. */
function maintenancePage(notice: MaintenanceNotice | null, now: number): NextResponse {
  return new NextResponse(maintenancePageHtml(notice, now), {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Retry-After": String(retryAfterSeconds(notice, now)),
      "X-Robots-Tag": "noindex, nofollow, nocache",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    },
  });
}

/** Nonce CSP for one admin request; Next reads the nonce from the request header. */
function withCsp(request: NextRequest, panelHosts: MediaHosts | null): NextResponse {
  const nonce = generateNonce();
  // Monitoring pages frame each Product's live site (sandboxed, https only); every other admin page keeps the short list.
  const frameHosts = cspRegion(request.nextUrl.pathname) === "monitoring" ? [...authKit.csp.frameHosts, "https:"] : authKit.csp.frameHosts;
  // Images, video and audio, and direct uploads: the environment's Media accounts and the panel's.
  const csp = buildCsp({ nonce, dev: !PRODUCTION, ...adminHosts(authKit.csp, panelHosts), frameHosts, allowInlineStyles: authKit.csp.allowInlineStyles });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

function redirectTo(request: NextRequest, path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, request.url), 307);
  response.headers.set("Cache-Control", "no-store");
  // The target URL carries the token; never pass it on to another site.
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

/**
 * Short links (@sahan-sac/auth-kit/short-link). Redirects only, so a mail
 * scanner that opens the link first changes nothing. An account or email link
 * needs its HMAC tag; the page it lands on still checks the token in the
 * database. A sign-in link sets the unlock cookie, as ?secret= does, without
 * the secret ever being in a URL.
 */
async function shortLink(request: NextRequest, link: ShortLink, now: number): Promise<NextResponse> {
  const keys = unlockKeysFromEnv();
  const callerIp = ip(request);
  const decision = await resolveShortLink(link, {
    authSecret: process.env.AUTH_SECRET,
    unlockGate: loginUnlockEnabled(),
    keys,
    now,
    paths: authKit.paths,
    // Same bucket and R22 rule as the ?secret= unlock below.
    rateLimit: async () => callerIp === UNKNOWN_IP || (await limit("unlock:ip", callerIp)).ok,
  });
  if (decision.kind === "locked") {
    if (link.kind === "signIn") log.warn("admin sign-in link refused", { ip: callerIp, reason: decision.reason });
    return locked(request);
  }
  const response = redirectTo(request, decision.location);
  if (decision.unlock && keys) response.cookies.set(UNLOCK_COOKIE, signUnlockCookie(now, keys), unlockCookieOptions(PRODUCTION));
  return response;
}

/**
 * The break-glass unlock form at ADMIN_UNLOCK_PATH (lib/admin/unlock-form.ts).
 * GET shows it; POST checks the secret with the same per-IP limit and
 * constant-time comparison the old ?secret= query used, sets the unlock
 * cookie and goes to the login page. The secret travels in a POST body only,
 * never in a URL. With the gate off there is nothing to unlock: a 404.
 */
async function unlockForm(request: NextRequest, path: string): Promise<NextResponse> {
  const keys = unlockKeysFromEnv();
  if (!loginUnlockEnabled() || !keys) return locked(request);
  // On whenever the site has a Turnstile secret (read here from process.env:
  // lib/env.ts is server-only and cannot load in the proxy).
  const turnstileSecret = turnstileSecretFor(process.env.TURNSTILE_SECRET?.trim());
  const turnstile = Boolean(turnstileSecret);
  const failedCookie = { httpOnly: true, sameSite: "strict", secure: PRODUCTION, path } as const;
  if (request.method === "GET" || request.method === "HEAD") {
    // Shown once: the view that shows a failure clears it, so Refresh gives a clean form.
    const failed = unlockFailure(request.cookies.get(UNLOCK_FAILED_COOKIE)?.value);
    const response = new NextResponse(unlockFormHtml({ action: path, failed, turnstile }), { status: 200, headers: unlockFormHeaders(turnstile) });
    // Only a GET shows the page, so only a GET uses the message up: a HEAD (a link preview, a prefetch) leaves it for the view that follows.
    if (request.method === "GET" && request.cookies.has(UNLOCK_FAILED_COOKIE)) response.cookies.set(UNLOCK_FAILED_COOKIE, "", { ...failedCookie, maxAge: 0 });
    return response;
  }
  // A refusal redirects back to the form (see UNLOCK_FAILED_COOKIE): the browser is left with a GET, so Refresh re-posts nothing.
  const refused = (failed: UnlockFailure) => {
    const response = NextResponse.redirect(new URL(path, request.url), 303);
    response.cookies.set(UNLOCK_FAILED_COOKIE, failed, { ...failedCookie, maxAge: UNLOCK_FAILED_MAX_AGE_SECONDS });
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
  if (request.method !== "POST") return locked(request);

  // The form posts to itself. A cross-site post, or a body bigger than a
  // short secret needs, is answered like any unknown page. Sec-Fetch-Site is
  // set by the browser itself and covers a browser that still sends
  // `Origin: null` for a same-origin form post.
  const origin = request.headers.get("origin");
  const sameOrigin =
    isAllowedOrigin(origin, {
      hosts: [request.headers.get("host"), request.headers.get("x-forwarded-host")],
      extraOrigins: [...siteOriginsFromEnv(), ...extraOrigins()],
    }) ||
    ((origin === null || origin === "null") && request.headers.get("sec-fetch-site") === "same-origin");
  // Content-Length may be absent (a proxy re-chunking the body): then the
  // body is read and measured instead of trusted.
  const declared = request.headers.get("content-length");
  if (!sameOrigin || (declared !== null && !(Number(declared) <= UNLOCK_FORM_MAX_BYTES))) {
    log.warn("admin unlock form post refused before reading", { sameOrigin, declared });
    return locked(request);
  }

  const callerIp = ip(request);
  // Same R22 rule as the ?secret= unlock below: an unknown IP is shared by
  // every caller, so limiting it would let one caller lock the owner out.
  const limited = callerIp === UNKNOWN_IP ? false : !(await limit("unlock:ip", callerIp)).ok;
  const raw = limited ? null : await request.text().catch(() => null);
  const body = raw !== null && raw.length <= UNLOCK_FORM_MAX_BYTES ? new URLSearchParams(raw) : null;
  // The person check comes before the secret: a script without a token never
  // gets to test a guess. Its failure says nothing about the secret.
  if (body && turnstile) {
    // The same list as lib/security/turnstile-check.ts: every configured and default domain.
    // With SITE_URL alone, a solved check on any other domain of the site was refused.
    const hostnames = turnstileHostnames(
      splitList(process.env.TURNSTILE_HOSTNAMES),
      siteOriginsFromEnv()
    );
    if (!PRODUCTION) hostnames.push("localhost");
    const verify = (token: FormDataEntryValue | null, timeoutMs?: number) =>
      verifyTurnstile({ token, secret: turnstileSecret, action: TURNSTILE_UNLOCK_ACTION, hostnames, remoteip: callerIp === UNKNOWN_IP ? undefined : callerIp, timeoutMs });
    let check = await verify(body.get(TURNSTILE_FIELD));
    // This page is the way in when other things are broken, so a Cloudflare
    // outage must not close it. The server decides what an outage is, never
    // the caller: with no token (the widget cannot load in an outage, and a
    // script simply omits it) the server asks Cloudflare itself. If Cloudflare
    // answers, it is up and the missing token is refused; only when it cannot
    // be reached or answers 5xx does the check step aside. The secret and the
    // rate limit below still apply.
    if (!check.ok && check.reason === "bad-token") check = await verify("outage-probe", 3_000);
    if (turnstileOutage(check)) {
      log.warn("admin unlock form: turnstile unreachable, check skipped", { ip: callerIp, reason: check.ok ? "" : check.reason });
    } else if (!check.ok) {
      log.warn("admin unlock form: turnstile rejected", { ip: callerIp, reason: check.reason });
      return refused("check");
    }
  }
  const secret = body?.get("secret");
  const accepted = typeof secret === "string" && secret.length <= 512 && isUnlockSecret(secret, keys);
  if (!accepted) {
    log.warn("admin unlock form refused", { ip: callerIp, limited });
    return refused("secret");
  }
  const response = NextResponse.redirect(new URL(LOGIN_PATH, request.url), 303);
  response.cookies.set(UNLOCK_COOKIE, signUnlockCookie(Date.now(), keys), unlockCookieOptions(PRODUCTION));
  // A refusal from an earlier attempt must not show on a later visit to the form.
  if (request.cookies.has(UNLOCK_FAILED_COOKIE)) response.cookies.set(UNLOCK_FAILED_COOKIE, "", { ...failedCookie, maxAge: 0 });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

/**
 * 308 to the active site domain (the same one canonicals use, lib/site/resolver.ts),
 * keeping path and query. Cached for an hour only, because the target moves
 * when the primary domain goes down or comes back.
 */
async function hostRedirect(request: NextRequest): Promise<NextResponse | null> {
  const origins = siteOriginsFromEnv();
  // The Host header, not nextUrl: nextUrl can carry the server's own hostname.
  // A spoofed Host only redirects its own sender, to a domain from the fixed list.
  const host = (request.headers.get("host") ?? "").replace(/:\d+$/, "");
  const redirect = shouldRedirectHost({
    method: request.method,
    pathname: request.nextUrl.pathname,
    host,
    siteOrigins: origins,
    deploymentHosts: [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL],
    production: process.env.VERCEL_ENV === "production",
  });
  if (!redirect) return null;
  const active = await activeUrlResolver(origins).resolve().catch(() => "");
  if (!active || new URL(active).hostname === host) return null;
  const target = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, active);
  const response = NextResponse.redirect(target, 308);
  response.headers.set("Cache-Control", "public, max-age=3600");
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  // 1. Scanner paths get a bare 404.
  if (isScannerPath(pathname)) return new NextResponse(null, { status: 404 });

  // 0. A domain attached to the deployment but not one of the site's own
  // goes to the active site domain (lib/site/host-redirect.ts).
  const redirect = await hostRedirect(request);
  if (redirect) return redirect;

  // 1a. Short links, before maintenance mode: an emailed link works during it too.
  const short = request.method === "GET" || request.method === "HEAD" ? parseShortLink(pathname, request.nextUrl.search) : null;
  if (short) return shortLink(request, short, Date.now());

  // 1b. The break-glass unlock form, when ADMIN_UNLOCK_PATH is set.
  const unlockPath = unlockFormPath(process.env.ADMIN_UNLOCK_PATH);
  if (unlockPath && pathname === unlockPath) return unlockForm(request, unlockPath);

  // 1c. Previews show drafts: a request with neither a session cookie nor a
  // valid share token gets a real 404 here, before a prerendered shell could
  // turn the page's own notFound() into a soft 200 (lib/blog/preview-gate.ts).
  if (pathname === "/preview" || pathname.startsWith("/preview/")) {
    const secret = process.env.AUTH_SECRET;
    const allowed = previewRequestAllowed(pathname, searchParams.get("t"), await hasSessionCookie(request), secret ? deriveShareKey(secret) : null, Date.now());
    if (allowed === false) return locked(request);
  }

  // 1d. A Feedback invite this site never signed gets a real 404 here, for the
  // same reason, and without a database read.
  const inviteToken = feedbackInviteToken(pathname);
  if (inviteToken !== null && !verifyTokenTag(inviteToken, process.env.AUTH_SECRET)) return locked(request);

  const adminPage = isAdminPage(pathname);
  const adminApi = isAdminApi(pathname);
  const machinePath = isCron(pathname) || isSignedWebhook(pathname);

  const now = Date.now();
  const bypassKeys = bypassKeysFromEnv();
  const bypassCookie = request.cookies.get(BYPASS_COOKIE)?.value;
  const hasBypassCookie = bypassKeys ? verifyBypassCookie(bypassCookie, now, bypassKeys) : false;

  // 2. Origin check for unsafe methods on /admin, /api/admin, and public
  // /api (not cron). Runs before maintenance mode so it also covers public
  // API routes like /api/contact and /api/chat, which otherwise return
  // inside the maintenance block below and never reach this check.
  if (UNSAFE_METHODS.has(request.method) && (adminPage || adminApi || (isApi(pathname) && !machinePath))) {
    const allowed = isAllowedOrigin(request.headers.get("origin"), {
      hosts: [request.headers.get("host"), request.headers.get("x-forwarded-host")],
      extraOrigins: [...siteOriginsFromEnv(), ...extraOrigins()],
    });
    if (!allowed) {
      // The admin surface never answers 403, so it cannot be told from a missing page.
      return adminPage || adminApi ? locked(request) : new NextResponse(null, { status: 403 });
    }
  }

  // 3. Maintenance mode for public paths. isMaintenanceExempt (pure, unit
  // tested in lib/admin/maintenance-bypass.test.ts) is the single source of
  // truth for the exemption rule: admin pages, admin API, cron, and a valid
  // bypass cookie. Called here with hasBypassCookie=false, it reduces to the
  // path-only check that decides whether to enter this block at all.
  if (!isMaintenanceExempt(pathname, false)) {
    const maintenance = await activeMaintenance();

    // 2a. Bypass query for maintenance: ?bypass-secret=... Checked before the
    // page below, which would otherwise answer every request without the
    // cookie, so the query that sets the cookie could never be reached.
    if (maintenance && !hasBypassCookie && searchParams.has(BYPASS_QUERY) && bypassKeys) {
      const callerIp = ip(request);
      // Same R22 rule as the unlock query below: an unknown IP is shared by
      // every caller, so limiting it would let one caller lock the owner out.
      const limited = callerIp === UNKNOWN_IP ? false : !(await limit("maintenance:ip", callerIp)).ok;
      const accepted = !limited && isValidBypassSecret(searchParams.get(BYPASS_QUERY), bypassKeys);
      if (!accepted) {
        log.warn("maintenance bypass refused", { ip: callerIp, limited });
        return maintenancePage(maintenance, now);
      }
      const clean = request.nextUrl.clone();
      clean.searchParams.delete(BYPASS_QUERY);
      const response = NextResponse.redirect(clean, 307);
      response.cookies.set(
        BYPASS_COOKIE,
        signBypassCookie(now, bypassKeys),
        bypassCookieOptions(PRODUCTION)
      );
      response.headers.set("Cache-Control", "no-store");
      return response;
    }

    if (maintenance && !isMaintenanceExempt(pathname, hasBypassCookie)) {
      return maintenancePage(maintenance, now);
    }

    // Agents asking for Markdown get the page's /md twin; HTML stays the default
    // (lib/seo/markdown-negotiation.ts). After maintenance, so it cannot skip it.
    // shortcut: Next overwrites Vary on prerendered HTML, so only the Markdown
    // answer says "Vary: Accept". Safe on Vercel (proxy runs before its cache);
    // a CDN in front that caches HTML must bypass or key on Accept for these paths.
    const twin = request.method === "GET" || request.method === "HEAD" ? markdownPath(pathname) : null;
    if (twin && prefersMarkdown(request.headers.get("accept"))) return NextResponse.rewrite(new URL(twin, request.url));

    // Public pages continue normally
    return NextResponse.next();
  }

  if (!adminPage && !adminApi) return NextResponse.next();

  // 5. IP allowlist for /admin and /api/admin.
  // Fail-open when the list is empty (nothing configured) and also when the
  // caller's IP cannot be determined (R22: without TRUSTED_PROXY_HOPS, or off
  // Vercel, every caller reads as "unknown"). An allowlist that fail-closed on
  // an unknown IP would lock out every visitor, including the owner, the
  // moment it is turned on outside a trusted-proxy deployment; failing open in
  // that one case keeps the allowlist a real filter for identified callers
  // while never turning into a silent full lockout. This is logged loudly so
  // the gap is visible in production logs, and documented in the settings UI.
  // The Media account hosts for the content policy are read with it, so both share one trip to KV.
  let panelHosts: MediaHosts | null = null;
  if (adminPage || adminApi) {
    const [allowlist, hosts] = await Promise.all([getIpAllowlist(), readKvSetting("media.hosts")]);
    panelHosts = hosts;
    if (allowlist.length > 0) {
      const callerIp = ip(request);
      if (callerIp === UNKNOWN_IP) {
        log.warn("admin IP allowlist is on but the client IP is unknown (set TRUSTED_PROXY_HOPS); allowing through");
      } else if (shouldBlockAdminByAllowlist(callerIp, allowlist)) {
        log.warn("admin access blocked by IP allowlist", { ip: callerIp });
        return locked(request);
      }
    }
  }

  // The hidden-login gate is on only when ADMIN_LOGIN_UNLOCK_SECRET is set.
  const unlockGate = loginUnlockEnabled();
  const keys = unlockKeysFromEnv();

  // 4a. Legacy unlock query: /admin or /admin/login with ?secret=... It puts
  // the secret in the URL (history, address-bar suggestions, request logs),
  // so it only works until ADMIN_UNLOCK_PATH is set; after that the
  // break-glass form (1b) and emailed sign-in links are the only ways in.
  if (unlockGate && !unlockPath && adminPage && searchParams.has(UNLOCK_QUERY) && (pathname === "/admin" || pathname === LOGIN_PATH)) {
    const callerIp = ip(request);
    // Same R22 fail-open rule as the IP allowlist above: without
    // TRUSTED_PROXY_HOPS (or off Vercel), every caller shares UNKNOWN_IP, so
    // rate-limiting it for real would let one caller exhaust the bucket for
    // everyone, including the owner. The unlock secret's own entropy is the
    // real defense here, not the per-IP counter.
    const limited = callerIp === UNKNOWN_IP ? false : !(await limit("unlock:ip", callerIp)).ok;
    if (callerIp === UNKNOWN_IP) log.warn("admin unlock: client IP is unknown (set TRUSTED_PROXY_HOPS); rate limit skipped");
    const accepted = !limited && keys !== null && isUnlockSecret(searchParams.get(UNLOCK_QUERY), keys);
    if (!accepted || !keys) {
      log.warn("admin unlock refused", { ip: callerIp, limited, configured: keys !== null });
      return locked(request);
    }
    log.warn("admin unlocked with the legacy ?secret= link; set ADMIN_UNLOCK_PATH and rotate ADMIN_LOGIN_UNLOCK_SECRET");
    const clean = request.nextUrl.clone();
    clean.searchParams.delete(UNLOCK_QUERY);
    const response = NextResponse.redirect(clean, 307);
    response.cookies.set(
      UNLOCK_COOKIE,
      signUnlockCookie(now, keys),
      unlockCookieOptions(PRODUCTION)
    );
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  // 4b. An invite or reset link carries an HMAC tag only this server can make, so a
  // link that verifies reaches the set-password page without the unlock cookie. The
  // page and the action still check the token in the database (single use, expiry).
  if (
    adminPage &&
    (pathname === SET_PASSWORD_PATH || pathname === CONFIRM_EMAIL_PATH) &&
    verifyTokenTag(searchParams.get("token"), process.env.AUTH_SECRET)
  ) {
    return withCsp(request, panelHosts);
  }

  // 4c. Optimistic session check (lib/auth/session-cookie.ts); the DAL makes the real one.
  const signedIn = await hasSessionCookie(request);

  if (adminApi) return signedIn ? withCsp(request, panelHosts) : locked(request);

  // A known browser (one that held a live session in the last 30 days) sees the login page
  // as an unlocked one does, so an ended session lands on the form and its notice, not the 404.
  const unlocked =
    !unlockGate ||
    (keys !== null &&
      (verifyUnlockCookie(request.cookies.get(UNLOCK_COOKIE)?.value, now, keys) ||
        verifyKnownBrowserCookie(request.cookies.get(KNOWN_BROWSER_COOKIE)?.value, now, keys)));
  if (!signedIn && !unlocked) return locked(request);

  if (!signedIn && pathname !== LOGIN_PATH && pathname !== FORGOT_PASSWORD_PATH) {
    const login = request.nextUrl.clone();
    login.pathname = LOGIN_PATH;
    login.search = "";
    login.searchParams.set("callbackUrl", `${pathname}${request.nextUrl.search}`);
    const response = NextResponse.redirect(login, 307);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  // 6. Headers for an allowed admin request.
  return withCsp(request, panelHosts);
}

export const config = {
  matcher: [
    // Skipped as well: robots.txt, the sitemaps and the generated share images. They are public and cached,
    // and crawlers ask for them often. The share image paths are spelled out so no /admin or /api path can match.
    "/((?!_next/static|_next/image|favicon.ico|robots\\.txt$|sitemap\\.xml$|sitemaps/|(?:about/|works/(?:[^/]+/)?|updates/[^/]+/)?opengraph-image[^/]*$|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|css|js|map|woff2?|ttf|otf|mp3|mp4|webm)$).*)",
    // Gated paths reach the proxy whatever they end in: /admin/blog/x.png is still an admin page.
    "/admin/:path*",
    "/api/:path*",
    "/preview/:path*",
  ],
};
