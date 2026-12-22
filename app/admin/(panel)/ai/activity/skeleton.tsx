// Mirrors ai/activity/page.tsx: title, analytics (period and view, totals, averages, charts), then the filter bar and log table.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ActivitySkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-40`} />
      <div className={`${bar} h-6 w-56`} />
      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className={`${bar} h-9 w-28`} />
        ))}
      </div>
      <div className="grid gap-4 s640:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${box} h-20`} />
        ))}
      </div>
      <div className={`${box} space-y-3 p-6`}>
        {[0, 1, 2].map((index) => (
          <div key={index} className={`${bar} h-4 w-full`} />
        ))}
      </div>
      <div className={`${box} flex flex-wrap gap-3 p-4`}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${bar} h-11 min-w-40 flex-1`} />
        ))}
      </div>
      <div className={`${box} space-y-3 p-6`}>
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className={`${bar} h-4 w-full`} />
        ))}
      </div>
    </SkeletonPage>
  );
}
