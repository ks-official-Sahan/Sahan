"use client";

import { useState } from "react";

import Icon from "@/components/icons/Icon";
import { cn } from "@/lib/utils";

/** An admin picture from the library. When the file does not load, a quiet tile of the same size says so. */
export default function Thumb({ src, alt = "", className }: { src: string; alt?: string; className: string }) {
  // The address that failed, not a flag, so a new picture gets its own try.
  const [failed, setFailed] = useState<string | null>(null);

  if (src === failed) {
    return (
      <span className={cn("grid place-items-center bg-muted text-muted-foreground", className)} title="Image did not load">
        <Icon lucideIconName="ImageOff" className="size-5" />
        <span className="sr-only">{alt ? `${alt} (image did not load)` : "Image did not load"}</span>
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- any library host; next/image would need each one allowlisted
    <img
      src={src}
      alt={alt}
      loading="lazy"
      // An image that failed before hydration sends no second error event.
      ref={(image) => {
        if (image?.complete && image.naturalWidth === 0) setFailed(src);
      }}
      onError={() => setFailed(src)}
      className={className}
    />
  );
}
