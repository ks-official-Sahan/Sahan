"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import type { AnimatedIconHandle } from "./animated/types";
import { LUCIDE_ICONS, type LucideIconName } from "./lucide-registry";
import { STATIC_ICONS, type ItshoverIconName } from "./static-icons";

export type { ItshoverIconName, LucideIconName };

/** The control whose hover or keyboard focus plays the icon's animation. */
const TRIGGER = "a, button, summary, label, [role='button'], [role='menuitem'], [role='tab'], [data-icon-trigger]";

/** The animation library and every animated icon: one chunk, fetched the first time any icon plays. */
const loadAnimated = () => import("./AnimatedIcon").then((mod) => mod.default);
type AnimatedIcon = Awaited<ReturnType<typeof loadAnimated>>;

const DEFAULT_STROKE_WIDTH = 2;

/** The icon at rest, as markup (static-icons.ts holds only our own generated constants). */
function restingMarkup(name: ItshoverIconName, strokeWidth = DEFAULT_STROKE_WIDTH): string {
  return STATIC_ICONS[name].replace(/\{([\d.]+)\}/, (_, scale) => String(Number(scale) * strokeWidth));
}

export interface IconProps {
  /** An animated itshover icon (components/icons/animated). Wins over `lucideIconName`. */
  name?: ItshoverIconName;
  /** A static lucide icon, for names itshover does not have. */
  lucideIconName?: LucideIconName;
  /** Size and color utilities. The SVG fills the box; the default is `size-4`. */
  className?: string;
  /** Accessible name. Without it the icon is decorative (`aria-hidden`). */
  label?: string;
  strokeWidth?: number;
  /** Pixel size, for call sites that size by number rather than class. */
  size?: number;
}

/** An icon choice that a config or CMS map can store and pass to <Icon>. */
export type IconSpec = Pick<IconProps, "name" | "lucideIconName">;

const TAP_PLAY_MS = 900;

/**
 * One icon for the whole app. An animated icon plays when the surrounding
 * link or button is hovered or keyboard-focused, so the whole control is the
 * target, not the few pixels of the SVG. Reduced motion keeps it still. The
 * page ships only the resting drawing; the first play swaps in the animated
 * one. It is loaded by hand, not with React.lazy: a lazy icon suspends a
 * client-side navigation until its chunk arrives.
 */
export default function Icon({ name, lucideIconName, className, label, strokeWidth, size }: IconProps) {
  const wrapper = useRef<HTMLSpanElement>(null);
  const handle = useRef<AnimatedIconHandle>(null);
  const wanted = useRef(false);
  const [Animated, setAnimated] = useState<AnimatedIcon | null>(null);
  const Static = !name && lucideIconName ? LUCIDE_ICONS[lucideIconName] : null;

  useEffect(() => {
    const own = wrapper.current;
    if (!name || !own) return;
    const target = own.parentElement?.closest<HTMLElement>(TRIGGER) ?? own;
    let mounted = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      clearTimeout(timer);
      wanted.current = true;
      if (handle.current) return handle.current.startAnimation();
      // Offline or a replaced deployment: the icon stays still, and the next hover tries again.
      void loadAnimated().then((loaded) => mounted && setAnimated(() => loaded), () => undefined);
    };
    const stop = () => {
      clearTimeout(timer);
      wanted.current = false;
      handle.current?.stopAnimation();
    };
    // A tap fires pointerleave right after pointerup, which would cut the
    // animation off before it is seen: let it play out first.
    const leave = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return stop();
      clearTimeout(timer);
      timer = setTimeout(stop, TAP_PLAY_MS);
    };
    // The focused element, not the trigger: focus may land on a child
    // (an input inside a label).
    const focusIn = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(":focus-visible")) start();
    };
    target.addEventListener("pointerenter", start);
    target.addEventListener("pointerleave", leave);
    target.addEventListener("focusin", focusIn);
    target.addEventListener("focusout", stop);
    return () => {
      mounted = false;
      target.removeEventListener("pointerenter", start);
      target.removeEventListener("pointerleave", leave);
      target.removeEventListener("focusin", focusIn);
      target.removeEventListener("focusout", stop);
      clearTimeout(timer);
    };
  }, [name]);

  // The animated drawing has just replaced the resting one: play it if the pointer or focus is still there.
  useEffect(() => {
    if (Animated && wanted.current) handle.current?.startAnimation();
  }, [Animated]);

  return (
    <span
      ref={wrapper}
      className={cn("inline-flex size-4 shrink-0", className)}
      style={size ? { width: size, height: size } : undefined}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {name ? (
        Animated ? (
          <Animated ref={handle} name={name} strokeWidth={strokeWidth} />
        ) : (
          <span className="contents" dangerouslySetInnerHTML={{ __html: restingMarkup(name, strokeWidth) }} />
        )
      ) : Static ? (
        <Static size="100%" strokeWidth={strokeWidth} aria-hidden />
      ) : null}
    </span>
  );
}
