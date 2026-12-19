// Stacked bars of one client's requests per UTC day, on the server: no chart
// library, no client JavaScript. The table under it is the accessible form of
// the same numbers, so the bars stay decorative apart from their text alternative.
import type { UsageBar } from "@/lib/api-clients/usage-chart";

const H = 120;
const SLOT = 12;
const BAR = 8;
const HATCH = "usage-chart-hatch";

// Three series are told apart by fill, texture and position in the stack, not by colour alone.
const SERIES = [
  { key: "ok", label: "Answered", swatch: "bg-foreground/55" },
  { key: "limited", label: "Rate limited", swatch: "" },
  { key: "failed", label: "Failed", swatch: "bg-destructive" },
] as const;

const sum = (bars: UsageBar[], key: "ok" | "limited" | "failed") => bars.reduce((total, bar) => total + bar[key], 0);

export default function UsageChart({ bars }: { bars: UsageBar[] }) {
  const totals = { ok: sum(bars, "ok"), limited: sum(bars, "limited"), failed: sum(bars, "failed") };
  const max = Math.max(...bars.map((bar) => bar.ok + bar.limited + bar.failed));
  const n = (value: number) => value.toLocaleString("en-GB");
  if (max === 0) return <p className="text-sm text-muted-foreground">No requests in the last {bars.length} days.</p>;
  const scale = H / max;
  const label = `Requests per day, last ${bars.length} days: ${n(totals.ok)} answered, ${n(totals.limited)} rate limited, ${n(totals.failed)} failed`;

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${bars.length * SLOT} ${H}`} className="h-40 w-full" role="img" aria-label={label} preserveAspectRatio="none">
        <defs>
          <pattern id={HATCH} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="2" height="4" className="fill-warning" />
          </pattern>
        </defs>
        {bars.map((bar, i) => {
          const x = i * SLOT + (SLOT - BAR) / 2;
          let base = H;
          const segments = SERIES.map((series) => {
            const height = bar[series.key] * scale;
            base -= height;
            if (height === 0) return null;
            const y = base;
            const shape =
              series.key === "limited" ? (
                <rect x={x} y={y} width={BAR} height={height} fill={`url(#${HATCH})`} className="stroke-warning" strokeWidth="1" />
              ) : (
                <rect x={x} y={y} width={BAR} height={height} className={series.key === "ok" ? "fill-foreground/55" : "fill-destructive"} />
              );
            return <g key={series.key}>{shape}</g>;
          });
          return (
            <g key={bar.day}>
              <title>{`${bar.day}: ${n(bar.ok)} answered, ${n(bar.limited)} rate limited, ${n(bar.failed)} failed`}</title>
              {segments}
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        {SERIES.map((series) => (
          <span key={series.key} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`inline-block size-3 rounded-sm border border-current ${series.swatch}`}
              style={series.key === "limited" ? { backgroundImage: "repeating-linear-gradient(45deg, hsl(var(--warning)) 0 2px, transparent 2px 4px)" } : undefined}
            />
            {series.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
