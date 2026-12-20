// Cookie consent for the public site (docs/legal.md). One essential cookie
// records the visitor's choice; only "granted" loads Vercel Analytics and
// Speed Insights. The site's own cookieless page counter (analytics-kit) runs
// either way, so it is not part of this choice.
//
// The cookie's lifetime is the re-ask schedule: an accept lasts 12 months, a
// decline 12 hours, after which the cookie is gone and the banner asks again.

export const CONSENT_COOKIE = "sahan_consent";

export type ConsentChoice = "granted" | "denied";

/** Seconds each choice is remembered. */
export const CONSENT_MAX_AGE: Record<ConsentChoice, number> = {
  granted: 365 * 24 * 60 * 60,
  denied: 12 * 60 * 60,
};

/** First-visit delay before the banner shows, so content loads first. */
export const CONSENT_ASK_DELAY_MS = 30_000;
/** Scrolling this share of the page shows the banner sooner. */
export const CONSENT_ASK_SCROLL = 0.5;

/** Event the footer's "Cookie settings" button sends to reopen the banner. */
export const CONSENT_OPEN_EVENT = "sahan:consent-open";
/** Event sent after the choice cookie changes, so readers re-read it. */
export const CONSENT_CHANGE_EVENT = "sahan:consent-change";

/** The stored choice in a `document.cookie` string, or null when none is stored. */
export function readConsent(cookieHeader: string): ConsentChoice | null {
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== CONSENT_COOKIE) continue;
    const value = rest.join("=");
    return value === "granted" || value === "denied" ? value : null;
  }
  return null;
}

/** A cookie string that stores a choice: for `document.cookie` or a `Set-Cookie` header. */
export function consentCookie(choice: ConsentChoice, secure: boolean): string {
  return `${CONSENT_COOKIE}=${choice}; Max-Age=${CONSENT_MAX_AGE[choice]}; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
}
