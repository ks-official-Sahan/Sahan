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
    // Read on scroll, not with an IntersectionObserver: a page streams in
    // under <Suspense>, so the h1 found at mount can be hidden or replaced,
    // and an observer on it reported "covered" at the top of the page.
    const check = () => {
      const heading = document.querySelector<HTMLElement>("#admin-main h1");
      const box = heading?.getBoundingClientRect();
      // 56px: the height of the sticky bar that covers the heading.
      const under = Boolean(heading && box && box.height > 0 && box.bottom < 56);
      setCovered((current) => {
        if (!under) return current ? null : current;
        const title = heading?.textContent ?? "";
        return current?.path === pathname && current.title === title ? current : { path: pathname, title };
      });
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [pathname]);

  const shown = covered?.path === pathname;
  const title = covered?.title ?? "";

  return (
    <p
      aria-hidden="true"
      className={cn(
        "hidden min-w-0 truncate s768:block text-[0.9375rem] font-semibold tracking-tight transition-[opacity,transform] duration-200 ease-[var(--ease-out)] motion-reduce:transition-opacity",
        shown ? "opacity-100" : "pointer-events-none translate-y-1.5 opacity-0 motion-reduce:translate-y-0"
      )}
    >
      {title}
    </p>
  );
}
