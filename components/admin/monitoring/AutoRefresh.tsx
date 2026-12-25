"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// The Monitors run every 30 minutes, so a refresh every five is enough.
// Re-reads the page's server data every `seconds` while the tab is visible, and
// once on return to a tab left long enough to be stale. router.refresh keeps
// client state, so open rows, forms and loaded previews stay as they are.
export default function AutoRefresh({ seconds = 300 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      last = Date.now();
      router.refresh();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, seconds * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= seconds * 1000) refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds]);
  return null;
}
