import Photo from "@/components/site/Photo";

import { cn } from "@/lib/utils";

/** The owner's portrait, the same one the public nav docks. Decorative: the name sits beside it. */
export default function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("relative block size-7 shrink-0 overflow-hidden rounded-full bg-muted", className)}>
      <Photo src="/me/sahan-close-up.webp" alt="" fill sizes="28px" className="object-cover [object-position:50%_18%]" />
    </span>
  );
}
