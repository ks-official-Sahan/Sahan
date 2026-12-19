// Mirrors feedback/page.tsx: header, status tabs, and a list of feedback cards (avatar, name, quote, actions).
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function FeedbackSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className={`${bar} h-11 w-96 max-w-full`} />

      <div className={`${box} divide-y divide-border`}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex gap-4 p-4">
            <div className="admin-skeleton size-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-3">
              <div className={`${bar} h-4 w-40`} />
              <div className={`${bar} h-3.5 w-full`} />
              <div className={`${bar} h-3.5 w-2/3`} />
            </div>
            <div className={`${bar} hidden h-9 w-24 shrink-0 s640:block`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
