// Mirrors ai/activity/page.tsx: header, the period, the four totals, limits, averages, the two trends, then the log.
import { bar, Header, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ActivitySkeleton() {
  return (
    <SkeletonPage>
      <Header action />
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-72 space-y-2">
            <div className={`${bar} h-6 w-40`} />
            <div className={`${bar} h-4 w-[32rem] max-w-full`} />
          </div>
          <div className={`${bar} h-[2.625rem] w-56`} />
        </div>
        <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-border s640:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="px-5 py-4">
              <div className={`${bar} h-3 w-20`} />
              <div className={`${bar} mt-3 h-7 w-14`} />
            </div>
          ))}
        </div>
        <div className="space-y-3">
          <div className={`${bar} h-5 w-44`} />
          <div className={`${bar} h-4 w-72 max-w-full`} />
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className={`${bar} h-5 w-24`} />
            <div className={`${bar} h-[2.625rem] w-72 max-w-full`} />
          </div>
          <Rows count={2} />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {[0, 1].map((index) => (
            <div key={index} className="rounded-2xl border border-border p-5 s640:p-6">
              <div className={`${bar} h-5 w-40`} />
              <div className="admin-skeleton mt-5 h-60 rounded-md" />
              <div className={`${bar} mt-5 h-4 w-32`} />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-4">
        <div className={`${bar} h-6 w-32`} />
        <div className="grid grid-cols-1 gap-4 s480:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index}>
              <div className={`${bar} h-3.5 w-16`} />
              <div className="admin-skeleton mt-2 h-11 rounded-md" />
            </div>
          ))}
        </div>
        <Rows count={5} />
      </div>
    </SkeletonPage>
  );
}
