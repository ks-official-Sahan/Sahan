"use client";

import { useEffect, useRef, type RefObject } from "react";

/** Fraction of the panel width a slow drag must cover to close it. */
const DISTANCE = 0.35;
/** px/ms: a flick this fast closes it regardless of distance. */
const VELOCITY = 0.11;
/** px of movement before the gesture picks an axis; vertical keeps native scroll. */
const SLOP = 8;

/**
 * Swipe a drawer toward its own edge to close it (left for a `side: "left"` drawer,
 * right for `"right"`): a flick or a drag past a third of `travel` closes it, anything
 * less springs back (the CSS transitions do the snap). Dragging the other way stretches
 * with friction instead of hitting a wall. `onProgress` gets 1 (open) to 0 (closed)
 * while dragging, so the caller can move what sits behind, and `null` when it ends.
 *
 * `travel` is how far the moving part goes between open and closed (default: the
 * panel's width). With `moveSelf: false` the panel stays put and only `onProgress`
 * moves things, for a menu that sits underneath the page it reveals.
 *
 * While dragging the panel carries `data-dragging`; CSS should drop its transition then.
 */
export function useSwipeToClose(
  ref: RefObject<HTMLElement | null>,
  {
    enabled,
    onClose,
    onProgress,
    side = "left",
    moveSelf = true,
    travel,
  }: {
    enabled: boolean;
    onClose: () => void;
    onProgress?: (progress: number | null) => void;
    side?: "left" | "right";
    moveSelf?: boolean;
    travel?: () => number;
  },
) {
  // Latest callbacks without re-binding the listeners on every render.
  const handlers = useRef({ onClose, onProgress, travel });
  useEffect(() => {
    handlers.current = { onClose, onProgress, travel };
  });

  useEffect(() => {
    const panel = ref.current;
    if (!panel || !enabled) return;

    let start: { x: number; y: number; t: number; id: number } | null = null;
    let axis: "x" | "y" | null = null;
    // Distance moved toward the closing edge; negative is the wrong way.
    let dx = 0;
    const toClose = side === "left" ? -1 : 1;
    const span = () => handlers.current.travel?.() ?? panel.offsetWidth;

    const reset = () => {
      start = null;
      axis = null;
      dx = 0;
      delete panel.dataset.dragging;
      panel.style.transform = "";
      handlers.current.onProgress?.(null);
    };

    const down = (event: PointerEvent) => {
      // One finger only: a second touch mid-drag would make the panel jump.
      if (start || event.button !== 0) return;
      if ((event.target as Element).closest("input, textarea, select, [data-no-swipe]")) return;
      start = { x: event.clientX, y: event.clientY, t: performance.now(), id: event.pointerId };
    };

    const move = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      if (!axis) {
        if (Math.hypot(x, y) < SLOP) return;
        axis = Math.abs(x) > Math.abs(y) ? "x" : "y";
        if (axis === "y") {
          start = null;
          axis = null;
          return;
        }
        panel.setPointerCapture(event.pointerId);
        panel.dataset.dragging = "";
      }
      const along = x * toClose;
      dx = along > 0 ? along : -6 * Math.sqrt(-along); // past the open edge: friction, not a wall
      if (moveSelf) panel.style.transform = `translateX(${dx * toClose}px)`;
      handlers.current.onProgress?.(Math.min(1, Math.max(0, 1 - dx / span())));
    };

    const up = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const dragged = axis === "x";
      const velocity = Math.abs(dx) / Math.max(1, performance.now() - start.t);
      const close = dragged && dx > 0 && (dx > span() * DISTANCE || velocity > VELOCITY);
      // A drag is not a tap: swallow the click the browser fires after it, so letting go
      // over the backdrop does not also run its tap-to-close.
      if (dragged) {
        const swallow = (click: Event) => click.stopPropagation();
        panel.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => panel.removeEventListener("click", swallow, { capture: true }));
      }
      if (!close) return reset();
      // Close from where the finger let go: transitions back on, close, and only then drop the
      // inline positions, so the panel glides on from there instead of flashing open first.
      start = null;
      axis = null;
      delete panel.dataset.dragging;
      handlers.current.onClose();
      requestAnimationFrame(() => requestAnimationFrame(reset));
    };

    // A mouse drag that starts on a link or image would become a native drag-and-drop,
    // which cancels the pointer stream mid-swipe.
    const noNativeDrag = (event: DragEvent) => event.preventDefault();
    panel.addEventListener("dragstart", noNativeDrag);
    panel.addEventListener("pointerdown", down);
    panel.addEventListener("pointermove", move);
    panel.addEventListener("pointerup", up);
    panel.addEventListener("pointercancel", reset);
    return () => {
      panel.removeEventListener("dragstart", noNativeDrag);
      panel.removeEventListener("pointerdown", down);
      panel.removeEventListener("pointermove", move);
      panel.removeEventListener("pointerup", up);
      panel.removeEventListener("pointercancel", reset);
      reset();
    };
  }, [ref, enabled, side, moveSelf]);
}
