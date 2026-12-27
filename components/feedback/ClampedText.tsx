"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

/** Long plain text cut after eight lines, with a button to read the rest. Short text renders as it is. */
export default function ClampedText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  // shortcut: judged by length, not measured. A card holds eight lines well before 600 characters; measure if cards get wider.
  const long = text.length + 40 * (text.split("\n").length - 1) > 600;

  return (
    <>
      <p className={cn(long && !open && "line-clamp-[8]")}>{text}</p>
      {long ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="press mt-2 min-h-11 text-sm font-semibold text-bICON underline-offset-4 hover:underline">
          {open ? "Show less" : "Read more"}
        </button>
      ) : null}
    </>
  );
}
