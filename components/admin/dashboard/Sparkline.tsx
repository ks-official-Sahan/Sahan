// A trend drawn on the admin's dot matrix, on the server: no chart library and
// no client JavaScript for the stat tiles. Each day is a column; the taller
// the stack of lit dots, the busier the day. The newest day takes the accent.
// Decorative; the tile states the numbers.

const ROWS = 5;
const STEP = 4;

export default function Sparkline({ values, className }: { values: number[]; className?: string }) {
  // A trend needs a few busy days to read as one; a lone spike at the edge is
  // three stacked dots that look like a menu button.
  if (values.filter((value) => value > 0).length < 3) return null;
  const max = Math.max(...values, 1);
  const last = values.length - 1;
  return (
    <svg viewBox={`0 0 ${values.length * STEP} ${ROWS * STEP}`} className={className} aria-hidden="true" focusable="false">
      {values.flatMap((value, x) => {
        // Every column keeps its base dot, so a quiet month still reads as a grid.
        const lit = Math.max(1, Math.round((value / max) * ROWS));
        return Array.from({ length: lit }, (_, y) => (
          <circle
            key={`${x}-${y}`}
            cx={x * STEP + STEP / 2}
            cy={(ROWS - y) * STEP - STEP / 2}
            r={1.15}
            className={x === last ? "fill-primary" : value > 0 ? "fill-foreground/45" : "fill-foreground/15"}
          />
        ));
      })}
    </svg>
  );
}
