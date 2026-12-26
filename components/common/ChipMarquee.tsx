import Marquee from "@/components/ui/marquee";
import { cn } from "@/lib/utils";
import React from "react";

interface ChipMarqueeProps {
  /** Accessible name for the list of chips. */
  label: string;
  /** Seconds for one full loop. Slower reads better; 30-45 is comfortable. */
  duration?: number;
  reverse?: boolean;
  /** Below this many chips a scrolling row looks empty, so they just wrap. */
  minItems?: number;
  className?: string;
  /** Names the row; the row's back, pause and forward buttons then sit beside it. */
  heading?: React.ReactNode;
  children: React.ReactNode;
}

const fade =
  "[mask-image:linear-gradient(to_right,transparent,#000_6%,#000_94%,transparent)]";

// A row of chips that drifts sideways on its own and can be dragged, flicked or swiped
// on a trackpad; it stops while held. Three guards keep it accessible:
//   - the moving copies are aria-hidden; a plain list carries the content for
//     assistive tech (visually hidden while the marquee is showing)
//   - with prefers-reduced-motion the marquee is dropped and the same chips
//     wrap in place, so nothing is clipped
//   - very short lists never scroll (a marquee of two chips looks broken)
const ChipMarquee = ({
  label,
  duration = 36,
  reverse,
  minItems = 5,
  className,
  heading,
  children,
}: ChipMarqueeProps) => {
  const items = React.Children.toArray(children);

  const list = (extra?: string) => (
    <ul aria-label={label} className={cn("flex flex-wrap gap-2", extra)}>
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );

  if (items.length < minItems) {
    return (
      <div className={className}>
        {heading}
        {list()}
      </div>
    );
  }

  return (
    // aria-hidden goes to Marquee, which puts it on the copies only, so its
    // controls are not focusable inside a hidden subtree.
    <Marquee
      aria-hidden="true"
      aria-label={`Move ${label}`}
      fadeClassName={fade}
      reverse={reverse}
      header={heading}
      still={list("sr-only motion-reduce:not-sr-only motion-reduce:flex motion-reduce:flex-wrap")}
      // Enough copies that a short list still fills a wide screen.
      repeat={Math.max(4, Math.ceil(24 / items.length))}
      className={cn("p-0 [--gap:0.5rem]", className)}
      style={{ "--duration": `${duration}s` } as React.CSSProperties}
    >
      {items}
    </Marquee>
  );
};

export default ChipMarquee;
