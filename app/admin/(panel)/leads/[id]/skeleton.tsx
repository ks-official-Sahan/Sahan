// Mirrors leads/[id]/page.tsx: back link, title with two actions, three fact cards, message, notes, email history.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function LeadDetailSkeleton() {
  return (
    <SkeletonPage className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-72 space-y-3">
          <div className={`${bar} h-8 w-72 max-w-full`} />
          <div className={`${bar} h-4 w-56 max-w-full`} />
        </div>
        <div className="flex gap-3">
          <div className={`${bar} h-12 w-36`} />
          <div className={`${bar} h-12 w-32`} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className={`${box} space-y-4 p-6`}>
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2">
              <div className={`${bar} h-3.5 w-16`} />
              <div className={`${bar} h-4 w-48 max-w-full`} />
            </div>
          ))}
        </div>
        <div className={`${box} space-y-4 p-6`}>
          <div className={`${bar} h-3.5 w-14`} />
          <div className="admin-skeleton h-11 rounded-md" />
          <div className={`${bar} h-3.5 w-24`} />
          <div className={`${bar} h-3 w-full`} />
          <div className={`${bar} h-6 w-14`} />
        </div>
        <div className={`${box} space-y-4 p-6`}>
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2">
              <div className={`${bar} h-3.5 w-20`} />
              <div className={`${bar} h-4 w-40 max-w-full`} />
            </div>
          ))}
        </div>
      </div>

      <div className={`${box} space-y-4 p-6`}>
        <div className={`${bar} h-5 w-24`} />
        <div className={`${bar} h-4 w-full`} />
        <div className={`${bar} h-4 w-3/4`} />
      </div>

      <div className={`${box} space-y-4 p-6`}>
        <div className={`${bar} h-5 w-20`} />
        <div className="admin-skeleton h-28 rounded-md" />
        <div className={`${bar} h-11 w-32`} />
      </div>

      <div className={`${box} space-y-3 p-6`}>
        <div className={`${bar} h-5 w-32`} />
        <div className="admin-skeleton h-16 rounded-xl" />
        <div className="admin-skeleton h-16 rounded-xl" />
      </div>
    </SkeletonPage>
  );
}
