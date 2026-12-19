// Mirrors leads/page.tsx: header, status pills with search and export, then the inquiry list
// (cards under 640px, a table from 640px), count and pager.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";
import { tableFrameClass } from "@/components/admin/ui/styles";

const COLUMNS = "grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.3fr)]";

export default function LeadsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="flex flex-wrap items-center gap-3">
        <div className={`${bar} h-11 w-80 max-w-full`} />
        <div className="admin-skeleton h-11 min-w-0 flex-1 basis-48 rounded-md" />
        <div className="admin-skeleton h-11 w-32 rounded-md" />
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border s640:hidden">
        {[0, 1, 2, 3].map((index) => (
          <li key={index} className="flex min-h-16 items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`${bar} h-4 w-36`} />
              <div className={`${bar} h-3 w-52 max-w-full`} />
            </div>
            <div className={`${bar} h-6 w-16 shrink-0`} />
          </li>
        ))}
      </ul>
      <div className={`${tableFrameClass} hidden s640:block`}>
        <div className="admin-skeleton h-11" />
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className={`grid ${COLUMNS} items-center gap-4 border-t border-border px-3 py-4`}>
            <div className={`${bar} h-4 w-28`} />
            <div className={`${bar} h-4 w-40`} />
            <div className={`${bar} h-4 w-20`} />
            <div className={`${bar} h-6 w-16`} />
            <div className={`${bar} h-3.5 w-20`} />
            <div className={`${bar} h-3.5 w-28`} />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className={`${bar} h-4 w-44`} />
        <div className="flex items-center gap-2">
          <div className={`${bar} h-10 w-24`} />
          <div className={`${bar} h-4 w-12`} />
          <div className={`${bar} h-10 w-20`} />
        </div>
      </div>
    </SkeletonPage>
  );
}
