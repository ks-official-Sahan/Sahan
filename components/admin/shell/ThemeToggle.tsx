"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import Icon from "@/components/icons/Icon";
import { cn } from "@/lib/utils";

const options = [
  { value: "light", label: "Light theme", icon: { name: "brightness-down" } },
  { value: "system", label: "System theme", icon: { lucideIconName: "Monitor" } },
  { value: "dark", label: "Dark theme", icon: { name: "moon" } },
] as const;

const subscribe = () => () => {};

/** Light, system and dark, backed by the same next-themes provider as the public site. */
export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  // The stored theme is unknown on the server, so nothing shows as selected
  // until the client has hydrated.
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );

  return (
    <div role="group" aria-label="Theme" className="flex items-center rounded-full border border-border bg-card p-0.5">
      {options.map(({ value, label, icon }) => {
        const selected = hydrated && theme === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={selected}
            onClick={() => setTheme(value)}
            className={cn(
              "inline-flex size-9 items-center justify-center rounded-full transition-[color,background-color,transform] duration-150 motion-safe:active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "bg-primary/[0.15] text-primary"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon {...icon} />
          </button>
        );
      })}
    </div>
  );
}
