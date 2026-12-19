// Mirrors emails/[id]/page.tsx: back link, subject with status badges, facts list, providers tried, events.
import { bar, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function EmailDetailSkeleton() {
  return (
    <SkeletonPage className="space-y-8">
      <div className="space-y-3">
        <div className={`${bar} h-4 w-20`} />
        <div className="flex flex-wrap items-center gap-3">
          <div className={`${bar} h-8 w-96 max-w-full`} />
          <div className={`${bar} h-8 w-40 s640:hidden`} />
          <div className={`${bar} h-6 w-20`} />
          <div className={`${bar} h-6 w-24`} />
        </div>
      </div>

      <div className="space-y-4 border-b border-border pb-8">
        {[0, 1, 2].map((index) => (
          <div key={index} className="flex flex-wrap gap-x-8 gap-y-1">
            <div className={`${bar} h-4 w-36`} />
            <div className={`${bar} h-4 w-64 max-w-full`} />
          </div>
        ))}
      </div>

      <div className="space-y-4 border-b border-border pb-8">
        <div className={`${bar} h-5 w-32`} />
        <div className={`${bar} h-4 w-72 max-w-full`} />
      </div>

      <div className="space-y-4">
        <div className={`${bar} h-5 w-20`} />
        <div className={`${bar} h-4 w-40`} />
      </div>
    </SkeletonPage>
  );
}
