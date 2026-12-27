"use client";

import { useState } from "react";

import { initialsOf } from "@/lib/initials";
import { cn } from "@/lib/utils";

// Initials until a photo is set, or when it does not load. The name next to it carries the meaning, so the image is decorative.
export default function FeedbackAvatar({ name, url, className }: { name: string; url: string | null; className?: string }) {
  // The address that failed, not a flag, so a new photo gets its own try.
  const [failed, setFailed] = useState<string | null>(null);

  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-xs font-semibold text-muted-foreground", className)}>
      {url && url !== failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin avatar from the Cloudinary account, already sized server-side
        <img
          src={url}
          alt=""
          width={40}
          height={40}
          loading="lazy"
          // An image that failed before hydration sends no second error event.
          ref={(image) => {
            if (image?.complete && image.naturalWidth === 0) setFailed(url);
          }}
          onError={() => setFailed(url)}
          className="size-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{initialsOf(name)}</span>
      )}
    </span>
  );
}
