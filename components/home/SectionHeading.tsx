import { cn } from "@/lib/utils";
import React from "react";

interface SectionHeadingProps {
  id: string;
  title: string;
  description?: string;
  /** Optional trailing action (a link), aligned to the heading's baseline. */
  action?: React.ReactNode;
  className?: string;
}

// Title and description stack vertically, capped at a readable measure. No
// eyebrow chip: the heading alone names the section.
const SectionHeading = ({
  id,
  title,
  description,
  action,
  className,
}: SectionHeadingProps) => (
  <div
    className={cn(
      "flex flex-wrap items-end justify-between gap-x-8 gap-y-5",
      className
    )}
  >
    <div className="max-w-[60ch]">
      <h2
        id={id}
        className="text-balance text-[length:clamp(2rem,1.2rem+3vw,3.5rem)] font-[650] leading-[1.04] tracking-[-0.035em]"
      >
        {title}
      </h2>
      {description && (
        <p className="mt-4 text-[length:clamp(1rem,0.95rem+0.3vw,1.15rem)] leading-relaxed text-secondaryT">
          {description}
        </p>
      )}
    </div>
    {action}
  </div>
);

export default SectionHeading;
