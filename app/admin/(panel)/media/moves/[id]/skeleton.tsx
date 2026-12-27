// Mirrors media/moves/[id]/page.tsx: header, the progress card, then a list of files.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function MoveSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="max-w-4xl space-y-8">
        <div className="space-y-4 rounded-2xl border border-border p-4 s640:p-6">
          <div className={`${bar} h-5 w-28`} />
          <div className={`${bar} h-4 w-44`} />
          <div className="admin-skeleton h-1.5 rounded-full" />
          <div className="flex gap-2">
            <div className={`${bar} h-9 w-20`} />
            <div className={`${bar} h-9 w-28`} />
          </div>
        </div>
        <div className="divide-y divide-border rounded-xl border border-border">
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2 px-4 py-3">
              <div className={`${bar} h-4 w-48 max-w-full`} />
              <div className={`${bar} h-3 w-32`} />
            </div>
          ))}
        </div>
      </div>
    </SkeletonPage>
  );
}
