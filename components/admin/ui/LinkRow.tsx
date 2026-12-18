"use client";

import type { MouseEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";

import { cn } from "@/lib/utils";

/**
 * A table row that opens `href` wherever it is clicked. The row's own link, in
 * its first cell, stays the route for the keyboard, for a screen reader and for
 * "open in a new tab"; this only makes the rest of the row a pointer target.
 */
export default function LinkRow({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();

  function open(event: MouseEvent<HTMLTableRowElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if ((event.target as HTMLElement).closest("a, button, input, select, textarea, label, summary")) return;
    // Dragging across the row to copy an address is not a click.
    if (window.getSelection()?.toString()) return;
    router.push(href);
  }

  return (
    <tr onClick={open} className={cn("cursor-pointer", className)}>
      {children}
    </tr>
  );
}
