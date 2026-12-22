// Mirrors ai/activity/page.tsx: title, a filter bar, then a table of rows.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ActivitySkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-40`} />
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
