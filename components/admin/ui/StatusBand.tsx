import type { ReactNode } from "react";

/** The state of a feature in one card, up to three cells: stacked on phones, equal columns from 768px. */
export function StatusBand({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--admin-lift)] s768:auto-cols-fr s768:grid-flow-col s768:grid-cols-none s768:divide-x s768:divide-y-0">{children}</div>
  );
}

/** One cell of the band: a named region, its figure, and what the figure means. */
export function Status({ id, title, figure, tone, children }: { id: string; title: string; figure: ReactNode; tone?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 space-y-1.5 px-5 py-4 s640:px-6 s640:py-5">
      <h2 id={id} className="text-xs font-medium text-muted-foreground">
        {title}
      </h2>
      <p className={`text-2xl font-light tabular-nums tracking-tight ${tone ?? ""}`}>{figure}</p>
      <div className="text-xs text-muted-foreground">{children}</div>
    </section>
  );
}
