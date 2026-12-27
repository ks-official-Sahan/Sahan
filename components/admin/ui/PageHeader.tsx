import type { ReactNode } from "react";
import Link from "next/link";

// The top of every panel page: where you came from, what this is, and the one
// thing to do here. One pattern, so the title and the main action never move.
export default function PageHeader({
  title,
  description,
  back,
  meta,
  actions,
}: {
  title: ReactNode;
  /** One sentence on what the page is for. Skip it when the title says it. */
  description?: ReactNode;
  /** The parent page. Shown above the title on every page below a list. */
  back?: { href: string; label: string };
  /** Badges or facts about the record, beside the title. */
  meta?: ReactNode;
  /** Buttons, right-aligned. At most one primary. */
  actions?: ReactNode;
}) {
  return (
    <header className="space-y-3">
      {back ? (
        <Link
          href={back.href}
          className="inline-flex min-h-6 items-center gap-1.5 rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <span aria-hidden="true">←</span>
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
            {meta}
          </div>
          {description ? <p className="mt-1.5 max-w-[70ch] text-pretty text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
