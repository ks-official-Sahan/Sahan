import type { ReactNode } from "react";

import { tileGridClass } from "./styles";

// Building blocks for admin loading skeletons. Compose them to mirror one
// page's real layout (same blocks, same places, same rhythm), so content lands
// where the grey shapes were. The sweep is skipped for reduced motion
// (admin.css). Wrap a composition in <SkeletonPage> for the busy status.

export const bar = "admin-skeleton rounded-full";
export const box = "admin-skeleton rounded-2xl border border-border";

export function Header({ back = false, action = false }: { back?: boolean; action?: boolean }) {
  return (
    <div className="space-y-3">
      {back ? <div className={`${bar} h-4 w-20`} /> : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-72">
          <div className={`${bar} h-8 w-48 max-w-full`} />
          <div className={`${bar} mt-3 h-4 w-80 max-w-full`} />
        </div>
        {action ? <div className={`${bar} h-12 w-36`} /> : null}
      </div>
    </div>
  );
}

export function Fields({ count }: { count: number }) {
  return (
    <div className="space-y-4">
      {Array.from({ length: count }, (_, index) => (
        <div key={index}>
          <div className={`${bar} h-3.5 w-28`} />
          <div className="admin-skeleton mt-2 h-11 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function Rows({ count }: { count: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div className="admin-skeleton h-11" />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-4 border-t border-border px-3 py-4">
          <div className={`${bar} h-4 w-2/5`} />
          <div className={`${bar} hidden h-4 w-1/6 s640:block`} />
          <div className={`${bar} ml-auto h-6 w-16`} />
        </div>
      ))}
    </div>
  );
}

/** Matches the tiles of components/admin/media/MediaLibrary.tsx. */
export function TilesSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className={tileGridClass}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="admin-skeleton aspect-[4/3]" />
          <div className="space-y-2 p-3">
            <div className={`${bar} h-4 w-3/4`} />
            <div className={`${bar} h-3 w-1/2`} />
            <div className={`${bar} h-3 w-1/3`} />
          </div>
        </div>
      ))}
    </div>
  );
}

// A titled card (heading, one line of help, then its body).
export function Panel({ children, help = true }: { children: ReactNode; help?: boolean }) {
  return (
    <div className="rounded-2xl border border-border p-6">
      <div className={`${bar} h-5 w-40`} />
      {help ? <div className={`${bar} mt-2 h-3.5 w-72 max-w-full`} /> : null}
      <div className="mt-5">{children}</div>
    </div>
  );
}

export function DotRows({ count }: { count: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <div className="admin-skeleton size-2.5 shrink-0 rounded-full" />
          <div className={`${bar} h-4 w-2/5`} />
          <div className={`${bar} ml-auto h-3.5 w-20`} />
        </div>
      ))}
    </div>
  );
}

export function SectionHead({ action = true }: { action?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className={`${bar} h-5 w-28`} />
      {action ? <div className={`${bar} h-10 w-32`} /> : null}
    </div>
  );
}


/** The busy wrapper every skeleton shares: one status for screen readers, then the page's own rhythm. */
export function SkeletonPage({ children, className = "space-y-8" }: { children: ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      {children}
      {/* Last, so the spacing between blocks does not push the first one down. */}
      <span className="sr-only">Loading</span>
    </div>
  );
}

/** Matches components/admin/ui/StatusBand.tsx: three cells, stacked on phones. */
export function StatusBandSkeleton() {
  return (
    <div className="grid grid-cols-1 divide-y divide-border rounded-2xl border border-border s768:auto-cols-fr s768:grid-flow-col s768:grid-cols-none s768:divide-x s768:divide-y-0">
      {[0, 1, 2].map((index) => (
        <div key={index} className="space-y-2.5 px-5 py-4 s640:px-6 s640:py-5">
          <div className={`${bar} h-3 w-28`} />
          <div className={`${bar} h-7 w-20`} />
          <div className={`${bar} h-3 w-44 max-w-full`} />
        </div>
      ))}
    </div>
  );
}

/** Matches components/admin/settings/SettingsLayout.tsx: the section list, then the sections with this many fields each. */
export function SettingsSkeleton({ nav, sections }: { nav: number; sections: number[] }) {
  return (
    <div className={nav > 1 ? "lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10" : undefined}>
      {nav > 1 ? (
        <div className="-mx-4 mb-6 flex gap-1.5 overflow-hidden border-b border-border px-4 py-3 lg:mx-0 lg:mb-0 lg:block lg:space-y-2 lg:border-0 lg:p-0">
          {Array.from({ length: nav }, (_, index) => (
            <div key={index} className={`${bar} h-8 w-24 shrink-0 lg:w-full [@media(pointer:coarse)]:h-11`} />
          ))}
        </div>
      ) : null}
      <div className="min-w-0 max-w-4xl space-y-5 xl:max-w-none">
        {sections.map((count, index) => (
          <section key={index} className="rounded-2xl border border-border p-5 s640:p-6 xl:grid xl:grid-cols-[17rem_minmax(0,1fr)] xl:gap-12">
            <div className="mb-5 space-y-2 xl:mb-0">
              <div className={`${bar} h-5 w-40`} />
              <div className={`${bar} h-4 w-80 max-w-full`} />
            </div>
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-6">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className={`${bar} h-4 w-48 max-w-full`} />
                  <div className={`${bar} h-3 w-72 max-w-full`} />
                </div>
                <div className={`${bar} h-[1.625rem] w-11`} />
              </div>
              {count > 0 ? <Fields count={count} /> : null}
              <div className={`${bar} h-9 w-28`} />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Matches components/admin/ui/FigureStrip.tsx: five figures, two columns on phones. */
export function FigureStripSkeleton() {
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-border s640:grid-cols-3 lg:grid-cols-5">
      {[0, 1, 2, 3, 4].map((index) => (
        <div key={index} className="px-5 py-4">
          <div className={`${bar} h-3 w-20`} />
          <div className={`${bar} mt-3 h-7 w-14`} />
        </div>
      ))}
    </div>
  );
}
