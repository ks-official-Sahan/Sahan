"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Large titles shrink into the top bar instead of vanishing: once the page's
 * h1 scrolls under the bar, its text shows here. Decorative (the h1 is the
 * real heading), so it is hidden from assistive technology.
 */
export default function TopbarTitle() {
  const pathname = usePathname();
  // Keyed by path, so a page without an h1 never shows the last page's title.
  const [covered, setCovered] = useState<{ path: string; title: string } | null>(null);

  useEffect(() => {
    const heading = document.querySelector<HTMLElement>("#admin-main h1");
    if (!heading) return;
    // 56px: the height of the sticky bar that covers the heading.
    const observer = new IntersectionObserver(
      ([entry]) => setCovered(entry.isIntersecting ? null : { path: pathname, title: heading.textContent ?? "" }),
      { rootMargin: "-56px 0px 0px 0px" }
    );
    observer.observe(heading);
    return () => observer.disconnect();
  }, [pathname]);

  const shown = covered?.path === pathname;
  const title = covered?.title ?? "";

  return (
    <p
      aria-hidden="true"
      className={cn(
        "min-w-0 max-w-[45%] truncate text-[0.9375rem] font-semibold tracking-tight transition-[opacity,transform] duration-200 ease-[var(--ease-out)] motion-reduce:transition-opacity",
        shown ? "opacity-100" : "pointer-events-none translate-y-1.5 opacity-0 motion-reduce:translate-y-0"
      )}
    >
      {title}
    </p>
  );
}
