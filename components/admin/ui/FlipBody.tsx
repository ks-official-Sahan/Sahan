"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * A `<tbody>` whose rows glide to their new place when their order changes, so
 * a reorder shows where the row went. Rows opt in with `data-flip={id}`.
 * Transform only, 200ms; nothing moves under reduced motion.
 */
export default function FlipBody({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLTableSectionElement>(null);
  const tops = useRef(new Map<string, number>());

  // No dependency list: the order arrives as new children from the server.
  useLayoutEffect(() => {
    const body = ref.current;
    if (!body) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, number>();
    for (const row of body.querySelectorAll<HTMLElement>(":scope > tr[data-flip]")) {
      const id = row.dataset.flip ?? "";
      const top = row.offsetTop;
      next.set(id, top);
      const before = tops.current.get(id);
      // Under 8px is a neighbour's text wrapping, not a move.
      if (!still && before !== undefined && Math.abs(before - top) >= 8) {
        row.animate([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], {
          duration: 200,
          easing: "cubic-bezier(0.23, 1, 0.32, 1)",
        });
      }
    }
    tops.current = next;
  });

  return (
    <tbody ref={ref} className={className}>
      {children}
    </tbody>
  );
}
