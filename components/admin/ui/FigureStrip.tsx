import type { ReactNode } from "react";

import { cardClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";

/** A dashboard's headline numbers in one card: two columns on phones, one row from 1024px. */
export function FigureStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <dl className={cn(cardClass, "grid grid-cols-2 divide-border overflow-hidden p-0 s640:grid-cols-3 lg:grid-cols-5 lg:divide-x [&>*]:border-border max-lg:[&>*]:border-b", className)}>
      {children}
    </dl>
  );
}

export function Figure({ label, children, tone }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 px-4 py-4 s480:px-5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1.5 text-xl font-light tabular-nums tracking-tight [overflow-wrap:anywhere] s480:text-2xl", tone)}>{children}</dd>
    </div>
  );
}
