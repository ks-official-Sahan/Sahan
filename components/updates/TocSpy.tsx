"use client";

import { useEffect } from "react";

/** Marks the contents link of the section being read with aria-current. Renders nothing. */
export default function TocSpy({ ids }: { ids: string[] }) {
  const key = ids.join("\n");
  useEffect(() => {
    const mark = (id: string) => {
      document.querySelectorAll<HTMLAnchorElement>("[data-toc] a").forEach((link) => {
        if (link.hash !== `#${id}`) return link.removeAttribute("aria-current");
        link.setAttribute("aria-current", "location");
        // Keep the active entry in view inside the rail. Only the rail's own scrollTop moves:
        // scrollIntoView would cancel a smooth page scroll in progress.
        const rail = link.closest("nav");
        if (!rail || !link.offsetParent) return;
        const box = rail.getBoundingClientRect();
        const row = link.getBoundingClientRect();
        if (row.top < box.top) rail.scrollTop -= box.top - row.top + 8;
        else if (row.bottom > box.bottom - 48) rail.scrollTop += row.bottom - box.bottom + 48;
      });
    };
    // A heading is "being read" once it passes under the floating nav, until the next one does.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) mark(entry.target.id);
      },
      { rootMargin: "-110px 0px -65% 0px" }
    );
    for (const id of key.split("\n")) {
      const heading = document.getElementById(id);
      if (heading) observer.observe(heading);
    }
    return () => observer.disconnect();
  }, [key]);
  return null;
}
