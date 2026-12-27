// Mirrors the Media library: title and description, a search field with
// account, kind and origin filters, the upload buttons, then a tile grid (2 columns on mobile, 5 from 1280px).
import { bar, Header, SkeletonPage, TilesSkeleton } from "@/components/admin/ui/Skeleton";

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
        <div className="admin-skeleton h-9 w-32 rounded-full" />
        <div className="admin-skeleton h-9 w-40 rounded-full" />
      </div>
      <TilesSkeleton />
    </SkeletonPage>
  );
}
