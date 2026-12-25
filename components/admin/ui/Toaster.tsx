"use client";

import { useEffect, useSyncExternalStore } from "react";

import {
  NO_TOASTS,
  dismissToast,
  getToasts,
  subscribeToasts,
  toast,
  type ToastKind,
} from "@/lib/admin/toast";
import Icon, { type IconSpec } from "@/components/icons/Icon";
import { PURGE_NOTICE, takePurgeNotice } from "@/lib/cache/purge-notice";
import { cn } from "@/lib/utils";

const kinds: Record<Exclude<ToastKind, "success">, { spec: IconSpec; icon: string }> = {
  error: { spec: { name: "triangle-alert" }, icon: "text-destructive" },
  info: { spec: { name: "info-circle" }, icon: "text-muted-foreground" },
};

/** Renders the toast queue. Mounted once by the admin shell. */
export default function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, () => NO_TOASTS);

  // Every admin save ends in a toast, so that is when to look for a failed purge.
  useEffect(() => {
    if (takePurgeNotice()) toast.info(PURGE_NOTICE, 10_000);
  }, [toasts]);

  return (
    <div
      role="region"
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-end gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pr-[max(1rem,env(safe-area-inset-right))]"
    >
      {toasts.map((item) => {
        return (
          <div
            key={item.id}
            role={item.kind === "error" ? "alert" : "status"}
            data-leaving={item.leaving}
            className="admin-toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-border bg-popover p-4 text-sm font-medium text-popover-foreground shadow-[var(--admin-pop)]"
          >
            {item.kind === "success" ? (
              // Success draws its own tick (Peak-End: the last thing seen is a win).
              <svg viewBox="0 0 20 20" aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success">
                <circle cx="10" cy="10" r="9" className="fill-current opacity-15" />
                <path d="M6 10.4l2.7 2.7L14.2 7.4" pathLength={1} className="admin-draw fill-none stroke-current" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <Icon {...kinds[item.kind].spec} className={cn("mt-0.5", kinds[item.kind].icon)} />
            )}
            <p className="min-w-0 flex-1 break-words">{item.message}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(item.id)}
              className="-m-2 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="x" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
