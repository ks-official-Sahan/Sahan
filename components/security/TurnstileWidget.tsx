"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";
import { preconnect } from "react-dom";

import { TURNSTILE_ORIGIN, TURNSTILE_SITE_KEY } from "@/lib/security/turnstile";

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

// Explicit render: tokens are single-use, so the form remounts this component
// (new `key`) after every submission to get a fresh widget and token.
export default function TurnstileWidget({ action, onToken = ignore }: TurnstileWidgetProps) {
  const container = useRef<HTMLDivElement>(null);
  // Follow the site's theme toggle, not the OS setting.
  const theme = useTheme().resolvedTheme === "light" ? "light" : "dark";
  // Opens the connection while the form is still being read, so the script and
  // the challenge iframe do not pay for DNS and TLS when they start.
  preconnect(TURNSTILE_ORIGIN);

  useEffect(() => {
    let cancelled = false;
    let widgetId: string | undefined;
    loadTurnstile()
      .then((api) => {
        if (cancelled || !container.current) return;
        widgetId = api.render(container.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          theme,
          size: "flexible",
          callback: onToken,
          "expired-callback": () => onToken(""),
          "timeout-callback": () => onToken(""),
          // Returning true tells the widget the error is handled, so it keeps
          // its own retry instead of also logging to the console.
          "error-callback": () => {
            onToken("");
            return true;
          },
        });
      })
      // Blocked script: no token, so the form uses its email/WhatsApp fallback.
      .catch(() => onToken(""));
    return () => {
      cancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
      onToken("");
    };
  }, [action, onToken, theme]);

  return <div ref={container} data-turnstile className="min-h-[65px]" />;
}
