"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";

// Public sitekey of the site's widget (safe to ship; the secret stays server-side).
const SITE_KEY = "0x4AAAAAAGtb_ah8rV9vxqc2";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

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
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing")));
    script.onerror = () => {
      loading = undefined; // allow a retry on the next mount
      script.remove();
      reject(new Error("turnstile script failed"));
    };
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

  useEffect(() => {
    let cancelled = false;
    let widgetId: string | undefined;
    loadTurnstile()
      .then((api) => {
        if (cancelled || !container.current) return;
        widgetId = api.render(container.current, {
          sitekey: SITE_KEY,
          action,
          theme,
          size: "flexible",
          callback: onToken,
          "expired-callback": () => onToken(""),
          "error-callback": () => onToken(""),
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
