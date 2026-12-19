"use client";

import { useEffect, useRef, useState } from "react";

/** Wait before the first label shows, so a pointer passing over the rail does not flash it. */
const DELAY = 200;
/** After one label hides, the next one within this window shows at once, without animation. */
const WARM = 300;

/**
 * One label for the collapsed sidebar rail. Any element inside `rootId` with a
 * `data-rail-tip` attribute shows it on hover or keyboard focus, to its right.
 * Each target already has its name for screen readers (an sr-only label), so the
 * bubble is aria-hidden and purely visual. Unlike `title` it appears on focus,
 * is styled, and is instant while the user moves along the rail.
 */
export default function RailTooltip({ rootId }: { rootId: string }) {
  const [tip, setTip] = useState<{ label: string; top: number; left: number; show: boolean; instant: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const warmUntil = useRef(0);

  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root) return;

    const show = (event: Event) => {
      const target = (event.target as Element).closest<HTMLElement>("[data-rail-tip]");
      if (!target || !root.contains(target)) return;
      // Pointer hover, or focus that came from the keyboard; not a mouse click's focus.
      if (event.type === "focusin" && !target.matches(":focus-visible")) return;
      const rect = target.getBoundingClientRect();
      const next = { label: target.dataset.railTip ?? "", top: rect.top + rect.height / 2, left: rect.right + 10 };
      window.clearTimeout(timer.current);
      if (performance.now() < warmUntil.current) {
        setTip({ ...next, show: true, instant: true });
      } else {
        setTip({ ...next, show: false, instant: true });
        timer.current = window.setTimeout(() => setTip((t) => (t ? { ...t, show: true, instant: false } : t)), DELAY);
      }
    };
    const hide = (event: Event) => {
      const target = (event.target as Element).closest("[data-rail-tip]");
      if (!target) return;
      window.clearTimeout(timer.current);
      setTip((t) => {
        if (t?.show) warmUntil.current = performance.now() + WARM;
        return t ? { ...t, show: false } : t;
      });
    };

    root.addEventListener("pointerover", show);
    root.addEventListener("focusin", show);
    root.addEventListener("pointerout", hide);
    root.addEventListener("focusout", hide);
    return () => {
      window.clearTimeout(timer.current);
      root.removeEventListener("pointerover", show);
      root.removeEventListener("focusin", show);
      root.removeEventListener("pointerout", hide);
      root.removeEventListener("focusout", hide);
    };
  }, [rootId]);

  if (!tip) return null;
  return (
    <div
      aria-hidden="true"
      className="rail-tip pointer-events-none fixed z-50 flex items-center"
      data-show={tip.show}
      data-instant={tip.instant || undefined}
      style={{ top: tip.top, left: tip.left }}
    >
      {/* The arrow points back at the icon the label belongs to. */}
      <span className="-mr-1 size-2 rotate-45 rounded-[1px] bg-foreground" />
      <span className="whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow-md">{tip.label}</span>
    </div>
  );
}
