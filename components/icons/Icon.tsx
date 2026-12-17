"use client";

import { LazyMotion, useReducedMotion } from "motion/react";
import { useEffect, useRef, type ComponentType, type RefAttributes } from "react";

import { cn } from "@/lib/utils";

import { ANIMATED_ICONS, type ItshoverIconName } from "./animated-registry";
import type { AnimatedIconHandle, AnimatedIconProps } from "./animated/types";
import { LUCIDE_ICONS, type LucideIconName } from "./lucide-registry";

export type { ItshoverIconName, LucideIconName };

type AnimatedComponent = ComponentType<AnimatedIconProps & RefAttributes<AnimatedIconHandle>>;

/** The control whose hover or keyboard focus plays the icon's animation. */
const TRIGGER = "a, button, summary, label, [role='button'], [role='menuitem'], [role='tab'], [data-icon-trigger]";

/** Module-level so every icon shares one import; the bundler caches the chunk. */
const loadFeatures = () => import("./motion-features").then((mod) => mod.default);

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

/**
 * One icon for the whole app. An animated icon plays when the surrounding
 * link or button is hovered or keyboard-focused, so the whole control is the
 * target, not the few pixels of the SVG. Reduced motion keeps it still. The
 * icons ship as one static map (animated-registry.ts), never lazily: a lazy
 * icon suspends a client-side navigation until its chunk arrives.
 */
const TAP_PLAY_MS = 900;

export default function Icon({ name, lucideIconName, className, label, strokeWidth, size }: IconProps) {
  const wrapper = useRef<HTMLSpanElement>(null);
  const handle = useRef<AnimatedIconHandle>(null);
  const reduced = useReducedMotion();
  const Animated = (name ? ANIMATED_ICONS[name] : null) as AnimatedComponent | null;
  const Static = !Animated && lucideIconName ? LUCIDE_ICONS[lucideIconName] : null;

  useEffect(() => {
    const own = wrapper.current;
    if (!Animated || reduced || !own) return;
    const target = own.parentElement?.closest<HTMLElement>(TRIGGER) ?? own;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      clearTimeout(timer);
      handle.current?.startAnimation();
    };
    const stop = () => {
      clearTimeout(timer);
      handle.current?.stopAnimation();
    };
    // A tap fires pointerleave right after pointerup, which would cut the
    // animation off before it is seen: let it play out first.
    const leave = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return stop();
      clearTimeout(timer);
      timer = setTimeout(() => handle.current?.stopAnimation(), TAP_PLAY_MS);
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
      target.removeEventListener("pointerenter", start);
      target.removeEventListener("pointerleave", leave);
      target.removeEventListener("focusin", focusIn);
      target.removeEventListener("focusout", stop);
      clearTimeout(timer);
    };
  }, [Animated, reduced]);

  return (
    <span
      ref={wrapper}
      className={cn("inline-flex size-4 shrink-0", className)}
      style={size ? { width: size, height: size } : undefined}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {Animated ? (
        <LazyMotion features={loadFeatures}>
          <Animated ref={handle} size="100%" strokeWidth={strokeWidth} />
        </LazyMotion>
      ) : Static ? (
        <Static size="100%" strokeWidth={strokeWidth} aria-hidden />
      ) : null}
    </span>
  );
}
