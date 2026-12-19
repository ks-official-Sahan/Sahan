// Mirrors chatbot/training/page.tsx: header with the add button, then the entries
// table. Phones: question with category and priority beneath; from 640px:
// category, priority, active badge, action.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function TrainingSkeleton() {
  return (
    <SkeletonPage>
      <Header action />
      <div className="overflow-hidden rounded-2xl border border-border">
        <div className="admin-skeleton h-11" />
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="flex items-center gap-4 border-t border-border px-4 py-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`${bar} h-4 w-3/4 max-w-md`} />
              <div className={`${bar} h-3 w-1/3 s640:hidden`} />
            </div>
            <div className={`${bar} hidden h-4 w-20 s640:block`} />
            <div className={`${bar} hidden h-4 w-10 s640:block`} />
            <div className={`${bar} h-6 w-12`} />
            <div className={`${bar} h-4 w-12`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
