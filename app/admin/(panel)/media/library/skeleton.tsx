// Mirrors the Media library: title and description, a search field with
// account, kind and origin filters, the upload buttons, then a tile grid (2 columns on mobile, 5 from 1280px).
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function LibrarySkeleton() {
  return (
    <SkeletonPage className="space-y-8">
      <Header />
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56 space-y-2">
          <div className={`${bar} h-3.5 w-28`} />
          <div className="admin-skeleton h-11 rounded-md" />
        </div>
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="min-w-0 flex-1 basis-40 space-y-2 s640:max-w-56">
            <div className={`${bar} h-3.5 w-14`} />
            <div className="admin-skeleton h-11 rounded-md" />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="admin-skeleton h-9 w-32 rounded-full" />
        <div className="admin-skeleton h-9 w-40 rounded-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 s640:grid-cols-3 lg:grid-cols-4 [@media(min-width:1280px)]:grid-cols-5">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="admin-skeleton aspect-[4/3]" />
            <div className="space-y-2 p-3">
              <div className={`${bar} h-4 w-3/4`} />
              <div className={`${bar} h-3 w-1/2`} />
              <div className={`${bar} h-3 w-1/3`} />
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
