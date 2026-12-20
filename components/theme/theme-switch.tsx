"use client";

import { useTheme } from "next-themes";
import React, { useRef, useSyncExternalStore } from "react";

import Icon, { type IconSpec } from "@/components/icons/Icon";

const subscribeNever = () => () => {};

const options = [
  { value: "light", label: "Light theme", icon: { name: "brightness-down" } },
  { value: "system", label: "System theme", icon: { lucideIconName: "Monitor" } },
  { value: "dark", label: "Dark theme", icon: { name: "moon" } },
] as const;

/**
 * Three-way theme radiogroup. The selected thumb slides between slots on a
 * spring (transform only); arrow keys move the selection (roving tabindex, as
 * the ARIA radiogroup pattern expects). Before hydration the theme is unknown,
 * so the frame renders empty at full size: no layout shift when it fills.
 */
const ThemeSwitch = () => {
  const { theme, setTheme } = useTheme();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  // false during SSR and hydration, true afterwards (theme is unknown on the server).
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const index = Math.max(0, options.findIndex((option) => option.value === theme));

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    setTheme(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      onKeyDown={onKeyDown}
      className="relative flex h-12 w-[146px] items-center rounded-full bg-foreground/[0.07] px-[6px] py-[4px] shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.22)]"
    >
      {mounted && (
        <>
          <span
            aria-hidden
            className="theme-thumb absolute left-[6px] top-1/2 h-9 w-11 -translate-y-1/2 rounded-full bg-foreground shadow-[0_1px_3px_rgb(0_0_0/0.35)]"
            style={{ transform: `translate(${index * 44}px, -50%)` }}
          />
          {options.map(({ value, label, icon }, i) => (
            <button
              key={value}
              ref={(node) => {
                refs.current[i] = node;
              }}
              type="button"
              role="radio"
              aria-checked={theme === value}
              aria-label={label}
              tabIndex={i === index ? 0 : -1}
              onClick={() => setTheme(value)}
              className="theme-option relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full"
            >
              <Icon {...(icon as IconSpec)} />
            </button>
          ))}
        </>
      )}
    </div>
  );
};

export default ThemeSwitch;
