// The break-glass unlock form. The hidden login is normally unlocked by an
// emailed sign-in link (/s/...). When none is at hand (expired, mail down),
// the owner opens ADMIN_UNLOCK_PATH and types (or lets a password manager
// fill) ADMIN_LOGIN_UNLOCK_SECRET into a password field. The form POSTs, so the
// secret never sits in a URL, browser history, address-bar suggestions, a
// Referer header or a request log. The path itself is only a hint: on its own
// it opens an empty form. proxy.ts serves and checks it; this module is pure.

import { createHash } from "node:crypto";

import { SITE_ASSETS, photoUrl } from "@/lib/image-loader.mjs";
import { TURNSTILE_FLEXIBLE_MIN_PX, TURNSTILE_ORIGIN, TURNSTILE_SITE_KEY, TURNSTILE_UNLOCK_ACTION } from "@/lib/security/turnstile";

/** Where a configured path may not point: app internals and the admin routes the proxy already owns. */
const RESERVED = /^\/(?:_next|api|admin\/(?:login|forgot-password|set-password|confirm-email|locked))(?:\/|$)/;
const SHAPE = /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

/**
 * ADMIN_UNLOCK_PATH as a usable path, or null when unset or unusable (then
 * the legacy `?secret=` unlock stays on, so a deploy without the variable
 * cannot lock the owner out). 8 to 120 characters, letters, digits, `_`, `-`
 * and `/` only, never an app or admin route.
 */
export function unlockFormPath(raw: string | undefined): string | null {
  const path = raw?.trim().replace(/\/+$/, "");
  if (!path || path.length < 8 || path.length > 120 || !SHAPE.test(path) || RESERVED.test(path)) return null;
  return path;
}

/** Largest POST body read from the form: a short secret and, when on, a Turnstile token (up to 2048). */
export const UNLOCK_FORM_MAX_BYTES = 4096;

const BASE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  "X-Robots-Tag": "noindex, nofollow, nocache",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
} as const;
const BASE_CSP = `default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' ${SITE_ASSETS}; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;

// The page's one inline script: the Show/Hide button of the secret field, and, for
// Turnstile, the compact size on a narrow card (Cloudflare's script reads data-size only after
// the page is parsed) and a submit that waits for a check still running. An error, a blocked
// script, 10 silent seconds or a second press lets the submit through: the server decides. The policy allows it by its hash, so no other inline script can run.
const TOGGLE_SCRIPT = `(function(){var b=document.getElementById("toggle"),i=document.getElementById("secret");b.hidden=false;b.addEventListener("click",function(){var show=i.type==="password";i.type=show?"text":"password";b.textContent=show?"Hide":"Show";b.setAttribute("aria-pressed",String(show));i.focus()});var w=document.querySelector(".cf-turnstile");if(!w)return;if(w.clientWidth<${TURNSTILE_FLEXIBLE_MIN_PX})w.dataset.size="compact";var f=i.form,s=document.getElementById("wait"),done=false,held=false;window.tsShow=function(){w.classList.add("on")};window.tsWait=function(){done=false};window.tsDone=function(){done=true;if(held){held=false;s.textContent="";f.requestSubmit()}return true};f.addEventListener("submit",function(e){if(done||held||!window.turnstile)return;e.preventDefault();held=true;s.textContent="Finishing the security check...";setTimeout(function(){if(held&&!w.classList.contains("on"))window.tsDone()},10000)})})()`;
const TOGGLE_HASH = `'sha256-${createHash("sha256").update(TOGGLE_SCRIPT).digest("base64")}'`;

/**
 * Headers for the form page: never cached, indexed or framed, and never
 * referred to another site. The referrer policy is `same-origin`, not
 * `no-referrer`: under `no-referrer` a browser sends `Origin: null` on the
 * form's own POST (Fetch spec, "append a request Origin header"), which the
 * proxy's same-origin check refuses, so every unlock attempt came back 404.
 * With Turnstile on, the policy also lets in Cloudflare's script and its
 * challenge frame, and nothing else; the page still has no inline script.
 */
export function unlockFormHeaders(turnstile: boolean): Record<string, string> {
  return {
    ...BASE_HEADERS,
    "Content-Security-Policy": turnstile
      ? `${BASE_CSP}; script-src ${TOGGLE_HASH} ${TURNSTILE_ORIGIN}; frame-src ${TURNSTILE_ORIGIN}; connect-src ${TURNSTILE_ORIGIN}`
      : `${BASE_CSP}; script-src ${TOGGLE_HASH}`,
  };
}

export type UnlockFailure = "secret" | "check";

/**
 * A refused attempt is answered with a redirect back to the form, not with the
 * error page itself: a page that answers a POST is re-posted by Refresh, which
 * showed the same error again (the person-check token is single-use) and spent
 * another attempt. This cookie carries which message to show across that one
 * redirect; the page view that shows it clears it. Its value only picks one of
 * the fixed messages below and is never echoed.
 */
export const UNLOCK_FAILED_COOKIE = "unlock_failed";
export const UNLOCK_FAILED_MAX_AGE_SECONDS = 60;
export const unlockFailure = (value: string | undefined): UnlockFailure | false => (value === "secret" || value === "check" ? value : false);
const FAILURE_TEXT: Record<UnlockFailure, string> = {
  secret: "That did not work. Check the secret and try again.",
  check: "The check that you are a person did not pass. Wait for it to finish, then try again.",
};

/** A copy of app/fonts/manrope-latin.woff2 in public/: this page loads no app CSS, so it cannot use the hashed one. */
const UNLOCK_FONT = "/fonts/manrope-latin.woff2";

// The admin's mark (components/admin/shell/BrandMark.tsx): the owner's portrait.
// Its full address, because this page is plain HTML from the proxy and loads no app code.
const UNLOCK_PORTRAIT = photoUrl("/me/sahan-mark.webp", 128);

/**
 * The page. `action` is a path from unlockFormPath (already restricted to safe
 * characters). `turnstile` adds the widget (implicit rendering: Cloudflare's
 * script finds the div and puts the token in the form). Same look as the
 * sign-in page (app/admin/admin.css), in plain CSS, following the system theme.
 */
export function unlockFormHtml({ action, failed, turnstile = false }: { action: string; failed: UnlockFailure | false; turnstile?: boolean }): string {
  const error = failed ? `<p class="error" id="error" role="alert">${FAILURE_TEXT[failed]}</p>` : "";
  const widget = turnstile
    ? `<div class="cf-turnstile" data-sitekey="${TURNSTILE_SITE_KEY}" data-action="${TURNSTILE_UNLOCK_ACTION}" data-theme="auto" data-size="flexible" data-appearance="interaction-only" data-before-interactive-callback="tsShow" data-callback="tsDone" data-error-callback="tsDone" data-expired-callback="tsWait"></div><p class="wait" id="wait" role="status"></p>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="color-scheme" content="dark light">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#f4f8f6">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0e1312">
  <title>Unlock</title>
  ${turnstile ? `<link rel="preconnect" href="${TURNSTILE_ORIGIN}">\n  <script src="${TURNSTILE_ORIGIN}/turnstile/v0/api.js" async defer></script>` : ""}
  <style>
    @font-face{font-family:"Manrope";font-style:normal;font-weight:200 800;font-display:swap;src:url("${UNLOCK_FONT}") format("woff2")}
    :root{--bg:#0e1312;--card:#161b1a;--fg:#dde4e0;--muted:#a2aeaa;--border:#2a3230;--input:#5f6d69;--accent:#b3a3ff;--accent-fg:#140c31;--error:#f7726e;--dot:rgba(221,228,224,.11);--shadow:inset 0 1px 0 rgba(255,255,255,.06),0 24px 48px -20px rgba(0,0,0,.7)}
    @media (prefers-color-scheme:light){:root{--bg:#f4f8f6;--card:#fff;--fg:#141f1c;--muted:#546360;--border:#d8dfdb;--input:#7d8a87;--accent:#5b36f0;--accent-fg:#fff;--error:#c31d1d;--dot:rgba(20,31,28,.13);--shadow:0 2px 6px rgba(18,33,29,.08),0 24px 48px -20px rgba(18,33,29,.28)}}
    *{box-sizing:border-box}
    html{-webkit-tap-highlight-color:transparent}
    button{touch-action:manipulation;-webkit-user-select:none;user-select:none}
    body{margin:0;min-height:100dvh;display:flex;flex-direction:column;gap:32px;align-items:center;justify-content:center;padding:40px 16px;background:var(--bg) radial-gradient(circle at center,var(--dot) 1px,transparent 1.5px) 0 0/12px 12px;color:var(--fg);font:16px/1.5 "Manrope",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
    .brand{display:flex;align-items:center;gap:10px;margin:0;font-size:18px;font-weight:700;letter-spacing:-.02em}
    .brand span{font-weight:500;color:var(--muted)}
    .brand img{width:28px;height:28px;border-radius:50%;object-fit:cover;background:var(--border)}
    
    form{width:100%;max-width:416px;padding:32px;border:1px solid var(--border);border-radius:24px;background:var(--card);box-shadow:var(--shadow)}
    @media (max-width:479px){form{padding:24px}.cf-turnstile{margin-left:-12px;margin-right:-12px}}
    h1{margin:0;font-size:28px;line-height:1.15;font-weight:600;letter-spacing:-.025em}
    .lead{margin:8px 0 24px;font-size:14px;color:var(--muted)}
    label{display:block;margin-bottom:8px;font-size:14px;font-weight:600}
    input{display:block;width:100%;height:56px;border:1px solid var(--input);border-radius:12px;padding:0 16px;background:var(--bg);color:var(--fg);font:inherit;transition:border-color .15s,box-shadow .15s}
    @media (hover:hover) and (pointer:fine){input:hover{border-color:var(--muted)}}
    input:focus-visible{outline:none;border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 40%,transparent)}
    .cf-turnstile.on{margin-top:16px}
    .wait{margin:0;font-size:14px;color:var(--muted)}
    .wait:not(:empty){margin-top:12px}
    .error{margin:8px 0 0;font-size:14px;color:var(--error)}
    button{display:block;margin-top:32px;width:100%;height:48px;border:0;border-radius:999px;padding:0 24px;background:var(--accent);color:var(--accent-fg);font:inherit;font-size:17px;font-weight:600;cursor:pointer;transition:transform .15s cubic-bezier(.23,1,.32,1),filter .15s}
    @media (hover:hover) and (pointer:fine){button:hover{filter:brightness(1.1)}}
    button:active{transform:scale(.97)}
    button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    .hint{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
    .secret{position:relative}
    .secret input{padding-right:84px}
    .toggle{position:absolute;top:6px;right:6px;margin:0;width:auto;min-width:68px;height:44px;padding:0 14px;border-radius:8px;background:transparent;color:var(--muted);font-size:14px}
    @media (hover:hover) and (pointer:fine){.toggle:hover{color:var(--fg)}}
    .toggle[hidden]{display:none}
    @media (prefers-reduced-motion:reduce){button,input{transition:none}button:active{transform:none}}
  </style>
</head>
<body>
  <p class="brand"><img src="${UNLOCK_PORTRAIT}" alt="" width="28" height="28">Sahan <span>Admin</span></p>
  <form method="post" action="${action}" autocomplete="on">
    <h1>Unlock</h1>
    <p class="lead">Enter the unlock secret to open the sign-in page.</p>
    <input class="hint" type="text" name="username" value="admin-unlock" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
    <label for="secret">Unlock secret</label>
    <div class="secret">
      <input id="secret" name="secret" type="password" autocomplete="current-password" required maxlength="512" autofocus${failed ? ' aria-invalid="true" aria-describedby="error"' : ""}>
      <button type="button" id="toggle" class="toggle" aria-controls="secret" aria-pressed="false" hidden>Show</button>
    </div>
    ${error}
    ${widget}
    <button type="submit">Unlock</button>
  </form>
  <script>${TOGGLE_SCRIPT}</script>
</body>
</html>`;
}
