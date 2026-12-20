"use client";

import { CONSENT_OPEN_EVENT } from "@/lib/consent";

/** Reopens the cookie banner (components/site/consent/ConsentGate.tsx). */
export default function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(CONSENT_OPEN_EVENT))}>
      Cookie settings
    </button>
  );
}
