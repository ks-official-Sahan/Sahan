import type { ReactNode } from "react";

import { bar, box, DotRows, Fields, FigureStripSkeleton, Header, Panel, Rows, SectionHead } from "@/components/admin/ui/Skeleton";

// Skeleton shown while an admin page streams in. Each variant mirrors the
// layout of the pages that use it (title, then the same blocks in the same
// places), so content lands where the grey boxes were. The sweep is skipped
// for users who ask for reduced motion (admin.css).

export type PanelLoadingVariant = "cards" | "table" | "form" | "formAside" | "sections" | "editor" | "dashboard" | "detail" | "title" | "monitoring" | "product";


const BODY: Record<PanelLoadingVariant, ReactNode> = {
  // Before the page is known (the shell is still checking the session): only what every page has.
  title: <Header />,
  // Index pages: a grid of link cards.
  cards: (
    <>
      <Header />
      <div className="grid gap-4 s640:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${box} h-28`} />
        ))}
      </div>
    </>
  ),
  // List pages: main action, filter row, table.
  table: (
    <>
      <Header action />
      <div className="flex flex-wrap gap-3">
        <div className="admin-skeleton h-11 w-full max-w-sm rounded-md" />
        <div className="admin-skeleton h-11 w-36 rounded-md" />
      </div>
      <Rows count={6} />
    </>
  ),
  // One form card under a parent link.
  form: (
    <>
      <Header back />
      <div className="max-w-2xl rounded-2xl border border-border p-6">
        <Fields count={4} />
        <div className={`${bar} mt-8 h-12 w-40`} />
      </div>
    </>
  ),
  // Record editors: fields on the left, image / save / status on the right.
  formAside: (
    <>
      <Header back />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] s1280:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="rounded-2xl border border-border p-6">
          <Fields count={6} />
        </div>
        <div className="space-y-6">
          <div className={`${box} h-56`} />
          <div className={`${box} h-24`} />
        </div>
      </div>
    </>
  ),
  // Long pages made of stacked form sections (settings, account).
  sections: (
    <>
      <Header />
      <div className="grid gap-8 [@media(min-width:1280px)]:grid-cols-2">
        {[3, 2, 2, 3].map((count, index) => (
          <div key={index} className="rounded-2xl border border-border p-6">
            <div className={`${bar} mb-6 h-5 w-40`} />
            <Fields count={count} />
          </div>
        ))}
      </div>
    </>
  ),
  // Post editor: title, body, then the publishing column.
  editor: (
    <>
      <Header back action />
      <div className="grid gap-6 [@media(min-width:1280px)]:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <div className={`${box} h-28`} />
          <div className={`${box} h-[28rem]`} />
        </div>
        <div className="space-y-6">
          <div className={`${box} h-64`} />
          <div className={`${box} h-48`} />
        </div>
      </div>
    </>
  ),
  // Dashboard: quick actions, four stat tiles, two panels.
  dashboard: (
    <>
      <Header />
      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${bar} h-10 w-32`} />
        ))}
      </div>
      <div className="grid gap-4 s640:grid-cols-2 [@media(min-width:1280px)]:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${box} h-[164px]`} />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={`${box} h-48`} />
        <div className={`${box} h-48`} />
      </div>
    </>
  ),
  // Monitoring dashboard: five-figure strip, Product cards (preview on top), recent incidents.
  monitoring: (
    <div className="space-y-8">
      <Header action />
      <FigureStripSkeleton />
      <div className="space-y-4">
      <SectionHead />
      <div className="grid gap-4 s640:grid-cols-2 s1280:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="overflow-hidden rounded-2xl border border-border">
            <div className="admin-skeleton aspect-[16/10]" />
            <div className="space-y-4 border-t border-border p-5">
              <div className={`${bar} h-5 w-36`} />
              <div className="flex gap-1.5">
                {[0, 1, 2].map((dot) => (
                  <div key={dot} className="admin-skeleton h-2 w-6 rounded-full" />
                ))}
              </div>
              <div className="admin-skeleton h-8 rounded-md" />
              <div className="grid grid-cols-3 gap-3">
                {[0, 1, 2].map((stat) => (
                  <div key={stat} className={`${bar} h-8`} />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      </div>
      <Panel>
        <DotRows count={4} />
      </Panel>
    </div>
  ),
  // One Product: stat line, live preview, Monitor rows, incident history, settings.
  product: (
    <div className="space-y-8">
      <Header back action />
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className={`${bar} h-4 w-32`} />
        ))}
      </div>
      <Panel help={false}>
        <div className="flex flex-wrap items-center gap-2">
          <div className={`${bar} h-10 w-56`} />
          <div className={`${bar} h-10 w-36`} />
          <div className="ml-auto flex gap-2">
            <div className="admin-skeleton size-9 rounded-full" />
            <div className="admin-skeleton size-9 rounded-full" />
          </div>
        </div>
        <div className="admin-skeleton mt-4 aspect-[16/10] w-full rounded-xl" />
        <div className={`${bar} mt-3 h-3 w-72 max-w-full`} />
      </Panel>
      <div className="space-y-4">
      <SectionHead action={false} />
      <div className="space-y-2">
        {[0, 1].map((index) => (
          <div key={index} className="flex items-center gap-4 rounded-xl border border-border px-4 py-4">
            <div className="admin-skeleton size-2.5 shrink-0 rounded-full" />
            <div className={`${bar} h-4 w-1/4`} />
            <div className={`${bar} hidden h-6 w-28 s640:block`} />
            <div className={`${bar} ml-auto h-6 w-16`} />
          </div>
        ))}
      </div>
      <div className={`${bar} h-9 w-36`} />
      </div>
      <Panel>
        <DotRows count={3} />
      </Panel>
      <Panel>
        <div className={`${bar} h-9 w-28`} />
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className={`${bar} h-4 w-80 max-w-full`} />
          <div className={`${bar} h-9 w-32`} />
        </div>
      </Panel>
    </div>
  ),
  // One record: preview or facts beside its form.
  detail: (
    <>
      <Header back />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className={`${box} h-72`} />
        <div className="rounded-2xl border border-border p-6">
          <Fields count={3} />
        </div>
      </div>
    </>
  ),
};

export default function PanelLoading({ variant = "cards" }: { variant?: PanelLoadingVariant }) {
  return (
    <div role="status" aria-busy="true" className="space-y-6">
      {BODY[variant]}
      {/* Last, so the spacing between blocks does not push the first one down. */}
      <span className="sr-only">Loading</span>
    </div>
  );
}
