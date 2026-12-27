import Link from "next/link";
import type { ReactNode } from "react";

import RollingNumber from "./RollingNumber";
import Sparkline from "./Sparkline";

// One number, where it comes from, and how it moved. Every tile is a link to
// the list behind the number, so a figure is never a dead end.

export interface StatTileProps {
  href: string;
  label: string;
  value: number;
  icon: ReactNode;
  /** What the number counts, in a few words. */
  caption: string;
  /** Last 30 days for the sparkline, oldest first. */
  trend?: number[];
  /** Change against the previous period, as "+3 vs last week". */
  delta?: { value: number; period: string };
  tone?: "default" | "attention";
}

const numberFormat = new Intl.NumberFormat("en");

export default function StatTile({ href, label, value, icon, caption, trend, delta, tone = "default" }: StatTileProps) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="group relative flex h-full flex-col justify-between gap-6 rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[var(--admin-lift)] transition-[border-color,background-color,transform] duration-200 ease-out-strong hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.985]"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-sm font-semibold text-muted-foreground">{label}</span>
        <span
          aria-hidden="true"
          className={`flex size-9 shrink-0 items-center justify-center rounded-full ${tone === "attention" && value > 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
        >
          {icon}
        </span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <RollingNumber value={numberFormat.format(value)} className="block text-[2.5rem] font-light tabular-nums tracking-tight" />
          <p className="mt-2 text-xs text-muted-foreground">
            {caption}
            {delta ? (
              <span className={`ml-1.5 font-semibold ${delta.value > 0 ? "text-foreground" : ""}`}>
                {delta.value > 0 ? "+" : ""}
                {numberFormat.format(delta.value)} {delta.period}
              </span>
            ) : null}
          </p>
        </div>
        {trend ? <Sparkline values={trend} className="h-5 w-[7.5rem] shrink-0" /> : null}
      </div>
    </Link>
  );
}
