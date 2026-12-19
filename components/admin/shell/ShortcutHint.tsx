"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** A keyboard shortcut drawn as keys: ⌘B on Apple devices, Ctrl B elsewhere (and on the server). */
export default function ShortcutHint({ letter }: { letter: string }) {
  const apple = useSyncExternalStore(subscribe, isApple, () => false);
  return (
    <kbd aria-hidden="true" className="ml-auto rounded border border-border bg-background px-1.5 py-0.5 font-sans text-[11px] leading-none text-muted-foreground">
      {apple ? "⌘" : "Ctrl "}
      {letter}
    </kbd>
  );
}
