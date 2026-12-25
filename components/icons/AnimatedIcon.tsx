"use client";

import { domAnimation, LazyMotion } from "motion/react";
import type { ComponentType, Ref, RefAttributes } from "react";

import { ANIMATED_ICONS } from "./animated-registry";
import type { AnimatedIconHandle, AnimatedIconProps } from "./animated/types";
import type { ItshoverIconName } from "./static-icons";

/** An icon that can play. Import it only through Icon.tsx, which loads it on the first play. */
export default function AnimatedIcon({ name, strokeWidth, ref }: { name: ItshoverIconName; strokeWidth?: number; ref: Ref<AnimatedIconHandle> }) {
  const Animated = ANIMATED_ICONS[name] as ComponentType<AnimatedIconProps & RefAttributes<AnimatedIconHandle>>;
  return (
    <LazyMotion features={domAnimation}>
      <Animated ref={ref} size="100%" strokeWidth={strokeWidth} />
    </LazyMotion>
  );
}
