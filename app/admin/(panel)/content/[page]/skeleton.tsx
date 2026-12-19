// Mirrors a Content page editor (home shown): back link and title, then one
// full-width row per section (chevron, name and help line, status and live
// version on the right).
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ContentPageSkeleton() {
  return (
    <SkeletonPage className="space-y-8">
      <Header back />
      <div className="space-y-4">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="flex items-center gap-4 rounded-2xl border border-border p-7">
            <div className="admin-skeleton size-3 shrink-0 rounded-sm" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`${bar} h-5 w-40`} />
              <div className={`${bar} h-3.5 w-80 max-w-full`} />
            </div>
            <div className="shrink-0 space-y-2 text-right">
              <div className={`${bar} ml-auto h-6 w-20`} />
              <div className={`${bar} ml-auto h-3 w-14`} />
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
