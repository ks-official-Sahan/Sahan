"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import Link from "next/link";
import { useEffect, useId, useState, useSyncExternalStore } from "react";

import {
  CONSENT_ASK_DELAY_MS,
  CONSENT_ASK_SCROLL,
  CONSENT_CHANGE_EVENT,
  CONSENT_OPEN_EVENT,
  consentCookie,
  readConsent,
  type ConsentChoice,
} from "@/lib/consent";

function subscribe(onChange: () => void) {
  window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
}
const readChoice = () => readConsent(document.cookie);
// undefined on the server and during hydration, so both renders agree.
const serverChoice = () => undefined;

/**
 * Loads Vercel Analytics and Speed Insights only after "Allow analytics", and
 * shows the cookie banner: 30s after a first visit's load (or once the visitor
 * scrolls halfway), never on top of the first paint. The footer's "Cookie
 * settings" reopens it. Non-modal: it never takes focus or blocks the page.
 * Lives outside <main>, which is transformed and would capture it.
 */
export default function ConsentGate({ vercel }: { vercel: boolean }) {
  const choice = useSyncExternalStore(subscribe, readChoice, serverChoice);
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const unasked = choice === null;

  useEffect(() => {
    const reopen = () => setOpen(true);
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    if (!unasked) return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);

    const timer = window.setTimeout(reopen, CONSENT_ASK_DELAY_MS);
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max > 0 && window.scrollY / max >= CONSENT_ASK_SCROLL) reopen();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
    };
  }, [unasked]);

  const choose = (next: ConsentChoice) => {
    // Written by script first so the choice applies at once; the server then
    // re-sets it, because Safari caps script-written cookies at 7 days.
    document.cookie = consentCookie(next, window.location.protocol === "https:");
    void fetch("/api/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choice: next }),
      keepalive: true,
    }).catch((error: unknown) => console.warn("[consent] server cookie not set", error));
    // Scripts already loaded stay in memory; a reload is the only way to stop them.
    if (choice === "granted" && next === "denied") {
      window.location.reload();
      return;
    }
    setOpen(false);
    window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
  };

  return (
    <>
      {vercel && choice === "granted" ? (
        <>
          <SpeedInsights />
          <Analytics />
        </>
      ) : null}
      {open ? (
        <section
          aria-labelledby={headingId}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
          className="consent-banner fixed inset-x-3 bottom-3 z-[2100] rounded-[24px] border border-bBORDERFADE bg-bBG p-5 text-[15px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.35)] s640:inset-x-auto s640:bottom-6 s640:left-6 s640:max-w-[400px] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.06),0_16px_40px_-12px_rgb(0_0_0/0.8)]"
        >
          <h2 id={headingId} className="text-[17px] font-semibold">
            Optional analytics
          </h2>
          <p className="mt-2 leading-relaxed opacity-80">
            May I load Vercel Analytics and Speed Insights to see how the site performs? Basic visit counts that use no cookies
            continue either way.{" "}
            <Link href="/cookies" className="underline underline-offset-4">
              Cookie policy
            </Link>
          </p>
          {choice ? (
            <p className="mt-2 text-sm opacity-70">
              Current choice: {choice === "granted" ? "analytics allowed" : "essential only"}.
            </p>
          ) : null}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => choose("denied")}>
              Essential only
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => choose("granted")}>
              Allow analytics
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
}
