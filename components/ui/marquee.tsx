import { cn } from "@/lib/utils";

interface MarqueeProps extends React.HTMLAttributes<HTMLDivElement> {
  reverse?: boolean;
  pauseOnHover?: boolean;
  vertical?: boolean;
  repeat?: number;
  /** Edge-fade mask for the scrolling track only, so the pause toggle stays fully visible. */
  fadeClassName?: string;
}

export default function Marquee({
  className,
  reverse,
  pauseOnHover = false,
  children,
  vertical = false,
  repeat = 4,
  "aria-hidden": ariaHidden,
  fadeClassName,
  ...props
}: MarqueeProps) {
  return (
    <div
      {...props}
      className={cn(
        "group/marquee relative flex overflow-hidden p-2 [--duration:40s] [--gap:1rem] [gap:var(--gap)]",
        {
          "flex-row": !vertical,
          "flex-col": vertical,
        },
        className
      )}
    >
      {/* CSS-only pause control (no client JS): a checkbox the copies read via :has(). */}
      <label className="marquee-toggle press absolute right-1 top-1/2 z-10 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-bBORDERFADE bg-bBG text-[11px] opacity-70 backdrop-blur-sm transition-opacity hover:opacity-100 has-[:focus-visible]:opacity-100 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-bICON motion-reduce:hidden">
        <input type="checkbox" className="marquee-pause peer sr-only" aria-label="Pause scrolling" />
        <svg viewBox="0 0 12 12" aria-hidden className="size-3 fill-current peer-checked:hidden">
          <rect x="2.5" y="2" width="2.4" height="8" rx="0.8" />
          <rect x="7.1" y="2" width="2.4" height="8" rx="0.8" />
        </svg>
        <svg viewBox="0 0 12 12" aria-hidden className="hidden size-3 fill-current peer-checked:block">
          <path d="M3.5 2.2v7.6a.6.6 0 0 0 .9.5l6-3.8a.6.6 0 0 0 0-1l-6-3.8a.6.6 0 0 0-.9.5z" />
        </svg>
      </label>
      <div
        className={cn("flex min-h-0 min-w-0 flex-1 overflow-hidden [gap:var(--gap)]", vertical && "flex-col", fadeClassName)}
      >
      {Array.from({ length: repeat }, (_, i) => (
        <div
          key={i}
          // Copies after the first only exist to make the loop seamless. inert, not just
          // aria-hidden: their links would otherwise stay in the Tab order, unannounced.
          inert={i > 0 || undefined}
          // A decorative caller's aria-hidden goes on the copies, not the root, so
          // the pause toggle is never a focusable control inside a hidden subtree.
          aria-hidden={ariaHidden}
          className={cn(
            "flex shrink-0 justify-around [gap:var(--gap)] motion-reduce:animate-none",
            {
              "animate-marquee flex-row": !vertical,
              "animate-marquee-vertical flex-col": vertical,
              "group-hover/marquee:[animation-play-state:paused]": pauseOnHover,
              // WCAG 2.2.2: keyboard focus and the pause toggle stop the motion too.
              // Named group: an outer `.group` (a hovered card) must not pause this one.
              "group-focus-within/marquee:[animation-play-state:paused] group-has-[.marquee-pause:checked]/marquee:[animation-play-state:paused]": true,
              "[animation-direction:reverse]": reverse,
            }
          )}
        >
          {children}
        </div>
      ))}
      </div>
    </div>
  );
}
