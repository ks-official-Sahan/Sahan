import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Placeholder for a screen or list with nothing to show yet. */
export default function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  heading: Heading = "h2",
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  /** h1 when the empty state is the whole page (a 404), h2 inside a page. */
  heading?: "h1" | "h2";
}) {
  return (
    <div
      className={cn(
        "admin-dots flex flex-col items-center gap-3 rounded-2xl border border-border px-6 py-14 text-center",
        className
      )}
    >
      {icon ? (
        <div aria-hidden="true" className="grid size-14 place-items-center rounded-full border border-border bg-card text-primary [&_svg]:size-6">
          {icon}
        </div>
      ) : null}
      <Heading className="text-lg font-semibold tracking-tight">{title}</Heading>
      {description ? <p className="max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}
