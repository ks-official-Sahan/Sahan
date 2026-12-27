// Mirrors media/moves/page.tsx: header, then one row for each move.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function MovesSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="max-w-4xl divide-y divide-border rounded-2xl border border-border">
        {[0, 1, 2].map((index) => (
          <div key={index} className="space-y-2 px-4 py-4">
            <div className={`${bar} h-4 w-56 max-w-full`} />
            <div className={`${bar} h-3 w-40`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
