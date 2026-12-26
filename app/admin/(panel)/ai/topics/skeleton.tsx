// Mirrors ai/topics/page.tsx: header, the Add button, then the queue as one divided list.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function TopicsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className={`${bar} h-12 w-44`} />
      <div className="divide-y divide-border rounded-2xl border border-border">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex items-start gap-3 px-4 py-4 s640:px-5">
            <div className="admin-skeleton mt-1.5 size-[1.625rem] shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2.5 pt-2">
              <div className={`${bar} h-4 w-3/5`} />
              <div className={`${bar} h-3 w-32`} />
              <div className={`${bar} h-9 w-24`} />
            </div>
            <div className={`${bar} h-9 w-[4.5rem]`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
