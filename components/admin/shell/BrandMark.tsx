import { cn } from "@/lib/utils";

// The admin's mark: an S on a 4x5 dot matrix, the same grid the charts,
// skeletons and empty states are drawn on. Decorative; the link names itself.
const ROWS = [".###", "#...", ".##.", "...#", "###."];

export default function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 20" aria-hidden="true" focusable="false" className={cn("h-6 w-[1.2rem] shrink-0", className)}>
      {ROWS.flatMap((row, y) =>
        [...row].map((cell, x) => (
          <circle key={`${x}-${y}`} cx={2 + x * 4} cy={2 + y * 4} r={1.5} className={cell === "#" ? "fill-primary" : "fill-foreground/15"} />
        ))
      )}
    </svg>
  );
}
