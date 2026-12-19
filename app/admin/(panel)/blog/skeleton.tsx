// Mirrors the Blog list: title and New post, search plus status filter, then a
// table (checkbox, title and slug, topic, status, updated). Topic and updated
// columns appear from their real breakpoints.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function BlogListSkeleton() {
  return (
    <SkeletonPage className="space-y-8">
      <Header action />
      <div className="flex flex-wrap gap-3">
        <div className="admin-skeleton h-11 w-full max-w-sm rounded-md" />
        <div className="admin-skeleton h-11 w-40 rounded-md" />
      </div>
      <div className="overflow-hidden rounded-2xl border border-border">
        <div className="admin-skeleton h-11" />
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="flex items-center gap-4 border-t border-border px-4 py-4">
            <div className="admin-skeleton size-4 shrink-0 rounded-sm" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`${bar} h-4 w-3/5 max-w-md`} />
              <div className={`${bar} h-4 w-2/5 s640:hidden`} />
              <div className={`${bar} h-3 w-2/5 max-w-xs`} />
              <div className={`${bar} h-3 w-1/2 s640:hidden`} />
            </div>
            <div className={`${bar} hidden h-4 w-28 lg:block`} />
            <div className={`${bar} h-6 w-20`} />
            <div className={`${bar} hidden h-4 w-28 s640:block`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
