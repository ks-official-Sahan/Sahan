"use client";

import React, { useEffect, useRef, useState } from "react";

import Icon from "@/components/icons/Icon";
import { Site } from "@/config/site";

// The two things in the footer that do something rather than go somewhere.

export const CopyEmailButton = () => {
  const [copied, setCopied] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timeout.current) clearTimeout(timeout.current);
    },
    []
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(Site.email);
    } catch {
      // Clipboard can be blocked; the address beside this button is a mailto link.
      return;
    }
    setCopied(true);
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      {/* The mark changes in place; the word beside it confirms what happened. */}
      <button
        type="button"
        onClick={copy}
        className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-secondaryT transition-colors duration-200 hover:bg-foreground/[0.08] hover:text-foreground"
      >
        <Icon name={copied ? "checked" : "copy"} className="size-4" />
        <span className="sr-only">Copy email address</span>
      </button>
      <span role="status" className="text-xs text-secondaryT">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
};

export const BackToTop = () => (
  <button
    type="button"
    onClick={() =>
      window.scrollTo({
        top: 0,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      })
    }
    className="press group inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground/[0.06] pl-4 pr-3 text-sm font-medium transition-colors duration-200 hover:bg-foreground/[0.12]"
  >
    Back to top
    <Icon
      name="arrow-up-right"
      className="size-4 -rotate-45 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 motion-reduce:transition-none"
    />
  </button>
);
