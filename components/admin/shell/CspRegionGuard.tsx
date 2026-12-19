"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { cspRegion } from "@/lib/admin/csp-region";

/**
 * Reloads the page when a client-side navigation lands in a different CSP
 * region from the one this document was loaded in. The CSP of a soft
 * navigation's response never replaces the document's, so without this the
 * Monitoring previews stay blocked (or another page keeps the wider list)
 * until a manual reload. Navigation within one region stays client-side.
 */
export default function CspRegionGuard() {
  const pathname = usePathname();
  useEffect(() => {
    const entry = performance.getEntriesByType("navigation")[0];
    if (!entry) return;
    // The navigation entry names the URL this document was loaded from; soft navigations never change it.
    if (cspRegion(new URL(entry.name).pathname) !== cspRegion(pathname)) window.location.reload();
  }, [pathname]);
  return null;
}
