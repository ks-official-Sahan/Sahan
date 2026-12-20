"use client";

import { useLinkStatus } from "next/link";

/**
 * A thin bar under a nav link while its navigation renders. Public pages have
 * no loading.tsx (a route fallback pushed their static content behind a
 * skeleton on first load), so this is the click's only feedback until the new
 * page commits. Always rendered and only faded, so it never shifts layout.
 * Must sit inside a next/link <Link>.
 */
export default function LinkPendingHint() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      data-pending={pending || undefined}
      className="pointer-events-none absolute inset-x-3 bottom-0.5 h-0.5 rounded-full bg-[#19cf31] opacity-0 transition-opacity duration-150 data-[pending]:animate-pulse data-[pending]:opacity-100 dark:bg-bCHIPSELECTED"
    />
  );
}
