"use client";

import { useEffect, useEffectEvent, useRef } from "react";

import Icon from "@/components/icons/Icon";
import { cn } from "@/lib/utils";

interface MarqueeProps extends React.HTMLAttributes<HTMLDivElement> {
  reverse?: boolean;
  pauseOnHover?: boolean;
  vertical?: boolean;
  repeat?: number;
  /** Edge-fade mask for the scrolling track only, so the pause toggle stays fully visible. */
  fadeClassName?: string;
  /** Names the row. With it the controls (back, pause, forward) sit beside it, not over the track. */
  header?: React.ReactNode;
  /** Shown instead of the moving track under reduced motion; screen readers always read it. */
  still?: React.ReactNode;
}

/** px of movement before a press counts as a drag; the other axis keeps native scroll. */
const SLOP = 6;
/** px one press of back or forward travels. */
const STEP = 220;
/** ms time constants of the slow-down after a flick and after a button press. */
const FLICK_MS = 325;
const STEP_MS = 110;

const control =
  "press flex size-9 cursor-pointer items-center justify-center rounded-full border border-bBORDERFADE bg-bBG transition-colors hover:border-bICON";

/**
 * A looping row (or column) that drifts by itself and can be moved by hand: drag or
 * flick it, or use the buttons beside a `header`. The drift is a CSS animation on the
 * compositor; a hand only moves that animation's clock, so there is no seam to reach
 * and no script running while nobody touches it.
 */
export default function Marquee({
  className,
  reverse,
  pauseOnHover = false,
  children,
  vertical = false,
  repeat = 4,
  "aria-hidden": ariaHidden,
  "aria-label": ariaLabel,
  fadeClassName,
  header,
  still,
  ...props
}: MarqueeProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; last: number; at: number; velocity: number; moving: boolean } | null>(null);
  const glideFrame = useRef(0);
  const swallowClick = useRef(false);

  useEffect(() => () => cancelAnimationFrame(glideFrame.current), []);

  const copies = () => [...(trackRef.current?.children ?? [])] as HTMLElement[];

  // Holds the drift through CSS, not animation.pause(): a scripted pause would make the
  // animation ignore the hover, focus and toggle rules from then on.
  const hold = (held: boolean) => rootRef.current?.toggleAttribute("data-held", held);

  /** Moves the content by `px` (positive: right or down) by moving every copy's clock. */
  const moveBy = (px: number) => {
    const all = copies();
    if (all.length < 2) return;
    const loop = vertical ? all[1].offsetTop - all[0].offsetTop : all[1].offsetLeft - all[0].offsetLeft;
    for (const copy of all) {
      const animation = copy.getAnimations()[0];
      const duration = Number(animation?.effect?.getComputedTiming().duration);
      if (!animation || !duration || !loop) continue;
      const next = Number(animation.currentTime ?? 0) + ((reverse ? px : -px) / loop) * duration;
      animation.currentTime = ((next % duration) + duration) % duration;
    }
  };

  /** Travels `distance` px, slowing down exponentially, then lets the drift go on. */
  const glide = (distance: number, slowdown: number) => {
    cancelAnimationFrame(glideFrame.current);
    hold(true);
    const start = performance.now();
    let done = 0;
    const tick = (now: number) => {
      const target = distance * (1 - Math.exp(-Math.max(0, now - start) / slowdown));
      moveBy(target - done);
      done = target;
      if (Math.abs(distance - done) > 0.5) glideFrame.current = requestAnimationFrame(tick);
      else hold(false);
    };
    glideFrame.current = requestAnimationFrame(tick);
  };

  // A sideways trackpad swipe (or Shift and the wheel) moves a row. Not a React prop: React
  // listens passively, and the browser would take the swipe as "go back".
  const onWheel = useEffectEvent((event: WheelEvent) => {
    const px = event.deltaX || (event.shiftKey ? event.deltaY : 0);
    if (!px || Math.abs(px) < Math.abs(event.shiftKey ? 0 : event.deltaY)) return;
    event.preventDefault();
    cancelAnimationFrame(glideFrame.current);
    hold(false);
    moveBy(-px);
  });
  useEffect(() => {
    const track = trackRef.current;
    if (!track || vertical) return;
    track.addEventListener("wheel", onWheel, { passive: false });
    return () => track.removeEventListener("wheel", onWheel);
  }, [vertical]);

  const onPointerDown = (event: React.PointerEvent) => {
    if (drag.current || event.button !== 0) return;
    // A finger on a column scrolls the page, which moves the same way.
    if (vertical && event.pointerType !== "mouse") return;
    cancelAnimationFrame(glideFrame.current);
    swallowClick.current = false;
    hold(true);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, last: vertical ? event.clientY : event.clientX, at: event.timeStamp, velocity: 0, moving: false };
    // On the window: a press that has not become a drag is not captured, so it can end outside the track.
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const press = drag.current;
    if (!press || event.pointerId !== press.id) return;
    if (!press.moving) {
      const along = Math.abs(vertical ? event.clientY - press.y : event.clientX - press.x);
      if (along < SLOP) return;
      press.moving = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const position = vertical ? event.clientY : event.clientX;
    const moved = position - press.last;
    press.velocity = moved / Math.max(1, event.timeStamp - press.at);
    press.last = position;
    press.at = event.timeStamp;
    moveBy(moved);
  };

  // Reads only refs, so the copy a press registered stays right after a render.
  function onPointerEnd(event: PointerEvent) {
    const press = drag.current;
    if (!press || event.pointerId !== press.id) return;
    window.removeEventListener("pointerup", onPointerEnd);
    window.removeEventListener("pointercancel", onPointerEnd);
    drag.current = null;
    swallowClick.current = press.moving;
    // Held still before letting go: no flick.
    const flick = press.moving && event.type === "pointerup" && event.timeStamp - press.at < 60 ? press.velocity * FLICK_MS : 0;
    if (Math.abs(flick) > 4) glide(flick, FLICK_MS);
    else hold(false);
  }

  // A drag is not a click. And the copies are inert, so a click on one lands on the track
  // behind it: hand it to the same item in the first copy, which is the live one.
  const onClickCapture = (event: React.MouseEvent) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const [live, ...echoes] = copies();
    if (!live || live.contains(event.target as Node)) return;
    for (const echo of echoes) {
      const index = [...echo.children].findIndex((item) => {
        const box = item.getBoundingClientRect();
        return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      });
      if (index >= 0) return (live.children[index] as HTMLElement).click();
    }
  };

  // CSS-only pause control: a checkbox the copies read via :has().
  const pause = (
    <label
      className={cn(
        "marquee-toggle press flex cursor-pointer items-center justify-center rounded-full border border-bBORDERFADE bg-bBG text-[11px] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-bICON motion-reduce:hidden",
        header
          ? "relative size-9 transition-colors hover:border-bICON"
          : "absolute right-1 top-1/2 z-10 size-8 -translate-y-1/2 opacity-70 backdrop-blur-sm transition-opacity hover:opacity-100 has-[:focus-visible]:opacity-100"
      )}
    >
      <input type="checkbox" className="marquee-pause peer sr-only" aria-label="Pause scrolling" />
      <svg viewBox="0 0 12 12" aria-hidden className="size-3 fill-current peer-checked:hidden">
        <rect x="2.5" y="2" width="2.4" height="8" rx="0.8" />
        <rect x="7.1" y="2" width="2.4" height="8" rx="0.8" />
      </svg>
      <svg viewBox="0 0 12 12" aria-hidden className="hidden size-3 fill-current peer-checked:block">
        <path d="M3.5 2.2v7.6a.6.6 0 0 0 .9.5l6-3.8a.6.6 0 0 0 0-1l-6-3.8a.6.6 0 0 0-.9.5z" />
      </svg>
    </label>
  );

  return (
    <div
      {...props}
      ref={rootRef}
      data-marquee=""
      className={cn(
        "group/marquee relative flex overflow-hidden p-2 [--duration:40s] [--gap:1rem] [gap:var(--gap)]",
        {
          "flex-row": !vertical,
          "flex-col": vertical,
        },
        className
      )}
    >
      {header ? (
        <div className="flex items-center justify-between gap-3 lg:contents">
          {header}
          <div role="group" aria-label={ariaLabel} className="flex shrink-0 gap-1.5 motion-reduce:hidden lg:order-last">
            <button type="button" aria-label="Scroll back" onClick={() => glide(STEP, STEP_MS)} className={control}>
              <Icon name="arrow-narrow-left" className="size-4" />
            </button>
            {pause}
            <button type="button" aria-label="Scroll forward" onClick={() => glide(-STEP, STEP_MS)} className={control}>
              <Icon name="arrow-narrow-right" className="size-4" />
            </button>
          </div>
        </div>
      ) : (
        pause
      )}
      {still}
      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onClickCapture={onClickCapture}
        onDragStart={(event) => event.preventDefault()}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 cursor-grab select-none overflow-hidden [gap:var(--gap)] active:cursor-grabbing",
          // A row takes sideways drags and leaves up and down to the page. A column that
          // stands still under reduced motion scrolls, or its lower items would be cut off.
          vertical ? "flex-col motion-reduce:overflow-y-auto" : "touch-pan-y",
          Boolean(still) && "motion-reduce:hidden",
          fadeClassName
        )}
      >
        {Array.from({ length: repeat }, (_, i) => (
          <div
            key={i}
            // Copies after the first only exist to make the loop seamless. inert, not just
            // aria-hidden: their links would otherwise stay in the Tab order, unannounced.
            inert={i > 0 || undefined}
            // A decorative caller's aria-hidden goes on the copies, not the root, so
            // the pause toggle is never a focusable control inside a hidden subtree.
            aria-hidden={ariaHidden}
            data-copy=""
            className={cn(
              "flex shrink-0 justify-around [gap:var(--gap)] motion-reduce:animate-none",
              {
                "animate-marquee flex-row": !vertical,
                "animate-marquee-vertical flex-col": vertical,
                "motion-reduce:hidden": vertical && i > 0,
                "group-hover/marquee:[animation-play-state:paused]": pauseOnHover,
                // WCAG 2.2.2: keyboard focus on an item, the pause toggle and a hand on the row stop
                // the drift. Focus on the controls does not, or pressing play would change nothing.
                // Named group: an outer `.group` (a hovered card) must not pause this one.
                "group-has-[[data-copy]_:focus-visible]/marquee:[animation-play-state:paused] group-has-[.marquee-pause:checked]/marquee:[animation-play-state:paused] group-data-[held]/marquee:[animation-play-state:paused]": true,
                "[animation-direction:reverse]": reverse,
              }
            )}
          >
            {children}
          </div>
        ))}
      </div>
    </div>
  );
}
