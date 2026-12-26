"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import { cn } from "@/lib/utils";

/**
 * A panel over the page: a bottom sheet on phones, a right-hand side panel
 * from 768px. Built on a native modal <dialog>, so focus is trapped inside,
 * Escape closes it, the page behind is inert, and focus returns to the
 * button that opened it. Controlled: `open` shows it, and every way of
 * closing it (Escape, the backdrop, the close button) calls `onClose`.
 */
export default function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Pinned below the scrolling body. */
  footer?: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    // Next keeps the page you leave mounted but hidden (cacheComponents), and only runs
    // this cleanup. A dialog left modal there would keep the new page inert.
    return () => dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={(event) => {
        // The close event arrives late: skip it when the effect has already reopened the dialog.
        if (!event.currentTarget.open) onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className={cn(
        // Forced: a parent's space-y-* gives its children a top margin, which lifted the sheet off its edge.
        "m-0 !mt-auto max-h-[88dvh] w-full max-w-none overflow-hidden rounded-t-3xl border border-border bg-card p-0 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-foreground shadow-[var(--admin-pop)]",
        "s768:ml-auto s768:!mt-0 s768:h-dvh s768:max-h-none s768:w-[28rem] s768:rounded-none s768:rounded-l-3xl s768:border-y-0 s768:border-r-0 s768:pl-0",
        "admin-sheet open:flex open:flex-col"
      )}
    >
      <div className="flex items-start gap-3 border-b border-border px-6 py-5">
        {/* A grab handle tells a phone user this is a sheet; it is decoration only. */}
        <span aria-hidden className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-muted-foreground/30 s768:hidden" />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate text-lg font-semibold tracking-tight">
            {title}
          </h2>
          {description ? (
            <div id={descriptionId} className="mt-0.5 text-sm text-muted-foreground">
              {description}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={() => dialogRef.current?.close()}
          className="-mr-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="x" className="size-5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6">{children}</div>
      {footer ? <div className="border-t border-border px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">{footer}</div> : null}
    </dialog>
  );
}
