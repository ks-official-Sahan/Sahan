"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { preconnect } from "react-dom";

import { TURNSTILE_FLEXIBLE_MIN_PX, TURNSTILE_ORIGIN, TURNSTILE_SITE_KEY } from "@/lib/security/turnstile";

const SCRIPT_SRC = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
// A script that neither loads nor fails (a stalled connection) would leave the
// form waiting for ever; after this long it counts as blocked.
const SCRIPT_TIMEOUT_MS = 10_000;

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

// Loaded by hand, once per page: with <Script strategy="afterInteractive">, a
// fresh load of /contact left only a preload link (no script tag, no
// window.turnstile), so the widget never appeared.
let loading: Promise<TurnstileApi> | undefined;
function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement("script");
    const fail = (message: string) => {
      window.clearTimeout(timer);
      loading = undefined; // allow a retry on the next mount
      script.remove();
      reject(new Error(message));
    };
    const timer = window.setTimeout(() => fail("turnstile script timed out"), SCRIPT_TIMEOUT_MS);
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail("turnstile missing");
    };
    script.onerror = () => fail("turnstile script failed");
    document.head.appendChild(script);
  });
  return loading;
}

// How long a held submit waits for a check that shows nothing to tap.
const HOLD_MS = 10_000;

const ignore = () => {};

interface TurnstileWidgetProps {
  /** Turnstile action (lib/security/turnstile.ts); the server checks it matches. */
  action: string;
  /**
   * Receives each fresh token, and "" when it expires or errors. Must be stable
   * (a state setter). Optional: inside a <form>, the widget's own hidden
   * TURNSTILE_FIELD input carries the token in the form data.
   */
  onToken?: (token: string) => void;
}

// Takes no room unless Cloudflare needs the visitor to tap. The form around it
// waits for a check still running when it is submitted.
// Explicit render: tokens are single-use, so the form remounts this component
// (new `key`) after every submission to get a fresh widget and token.
export default function TurnstileWidget({ action, onToken = ignore }: TurnstileWidgetProps) {
  const container = useRef<HTMLDivElement>(null);
  const [challenged, setChallenged] = useState(false);
  const [waiting, setWaiting] = useState(false);
  // Follow the site's theme toggle, not the OS setting.
  const theme = useTheme().resolvedTheme === "light" ? "light" : "dark";
  // Opens the connection while the form is still being read, so the script and
  // the challenge iframe do not pay for DNS and TLS when they start.
  preconnect(TURNSTILE_ORIGIN);

  useEffect(() => {
    let cancelled = false;
    // Out of the layout until needed (an empty row would double the form's gap), so put it back to measure.
    const box = container.current;
    if (box) box.style.position = "static";
    const compact = (box?.clientWidth ?? 0) < TURNSTILE_FLEXIBLE_MIN_PX;
    if (box) box.style.position = "";
    let widgetId: string | undefined;
    // Hold a submit until the check answers. An error or a blocked script lets
    // it through (the server decides), and so does a second press or a form that
    // is not filled in, so its own messages show at once.
    const form = container.current?.closest("form");
    let settled = false;
    let tapNeeded = false;
    let holdTimer: number | undefined;
    let held: HTMLElement | null | undefined;
    const hold = (event: SubmitEvent) => {
      if (settled || held !== undefined || !form?.matches(":valid")) return;
      event.preventDefault();
      event.stopPropagation();
      held = event.submitter;
      setWaiting(true);
      holdTimer = window.setTimeout(() => !tapNeeded && settle(), HOLD_MS);
    };
    const settle = () => {
      settled = true;
      window.clearTimeout(holdTimer);
      if (held === undefined) return;
      const submitter = held;
      held = undefined;
      setWaiting(false);
      // After React has rendered the token onToken just stored.
      setTimeout(() => !cancelled && form?.requestSubmit(submitter));
    };
    form?.addEventListener("submit", hold, true);
    loadTurnstile()
      .then((api) => {
        if (cancelled || !container.current) return;
        widgetId = api.render(container.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          theme,
          size: compact ? "compact" : "flexible",
          appearance: "interaction-only",
          "before-interactive-callback": () => {
            tapNeeded = true;
            setChallenged(true);
          },
          callback: (token: string) => {
            onToken(token);
            settle();
          },
          "expired-callback": () => {
            settled = false;
            onToken("");
          },
          "timeout-callback": () => onToken(""),
          // Returning true tells the widget the error is handled, so it keeps
          // its own retry instead of also logging to the console.
          "error-callback": () => {
            onToken("");
            settle();
            return true;
          },
        });
      })
      // Blocked script: no token, so the form uses its email/WhatsApp fallback.
      .catch(() => {
        onToken("");
        if (!cancelled) settle();
      });
    return () => {
      cancelled = true;
      window.clearTimeout(holdTimer);
      form?.removeEventListener("submit", hold, true);
      if (widgetId) window.turnstile?.remove(widgetId);
      onToken("");
    };
  }, [action, onToken, theme]);

  return (
    <>
      {/* xs:-mx-3: the widget needs 300px, a phone's card gives 278px inside its padding. */}
      <div ref={container} data-turnstile className={challenged ? "xs:-mx-3" : "absolute xs:-mx-3"} />
      <p role="status" className={waiting ? "text-sm text-muted-foreground" : "sr-only"}>
        {waiting ? "Finishing the security check..." : ""}
      </p>
    </>
  );
}
