// Mirrors ai/history/page.tsx: a title, the compare form, then the version rows.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function HistorySkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-40`} />
      <div className={`${box} space-y-3 p-6`}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${bar} h-10 w-full`} />
        ))}
      </div>
    </SkeletonPage>
  );
}
