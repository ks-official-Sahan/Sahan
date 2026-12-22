"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import { ADMIN_HOME } from "@/lib/admin/active";
import { useSwipeToClose } from "@/lib/use-swipe-to-close";

import BrandMark from "./BrandMark";
import Nav, { type NavSectionView } from "./Nav";

/**
 * Navigation drawer for widths below the desktop sidebar (1024px). A native
 * modal <dialog> gives focus trapping, Escape to close and focus return for
 * free. It closes itself when a link is followed or the viewport grows past
 * the sidebar breakpoint, so the page is never left inert behind a hidden
 * dialog. It slides in from the left (CSS, `.admin-drawer`) and can be
 * swiped back out. `footer` holds the account controls, so the drawer is the
 * whole shell on a phone.
 */
export default function MobileNav({ sections, footer }: { sections: NavSectionView[]; footer?: ReactNode }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = () => dialogRef.current?.close();
  useSwipeToClose(dialogRef, { enabled: true, onClose: close });

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (query.matches) dialogRef.current?.close();
    };
    query.addEventListener("change", closeOnDesktop);
    return () => query.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-label="Open navigation"
        aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}
        className="inline-flex size-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon lucideIconName="Menu" className="size-5" />
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClick={(event) => {
          // A click on the backdrop lands on the dialog element itself.
          // Checked by position too: after a swipe the click also lands on the dialog itself.
          const box = event.currentTarget.getBoundingClientRect();
          if (event.target === event.currentTarget && (event.clientX > box.right || event.clientX < box.left)) event.currentTarget.close();
        }}
        className="admin-drawer m-0 h-dvh max-h-none w-72 max-w-[85vw] rounded-r-2xl border-r border-border bg-card p-0 pl-[env(safe-area-inset-left)] text-foreground"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-border pl-4 pr-2">
            <Link
              id={titleId}
              href={ADMIN_HOME}
              onClick={close}
              className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-base font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BrandMark />
              Sahan
              <span className="text-sm font-medium text-muted-foreground">Admin</span>
            </Link>
            <button
              type="button"
              aria-label="Close navigation"
              onClick={close}
              className="inline-flex size-11 items-center justify-center rounded-full transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="x" className="size-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            <Nav sections={sections} onNavigate={close} />
          </div>
          {footer ? (
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>
          ) : null}
        </div>
      </dialog>
    </div>
  );
}
