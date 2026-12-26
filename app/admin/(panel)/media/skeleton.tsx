// Mirrors media/page.tsx: header, five figures, account health, storage by
// account and kind, the upload trend, then the file lists.
import { bar, FigureStripSkeleton, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function ListPanel({ rows }: { rows: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div className="space-y-2 px-5 py-5 s640:px-6">
        <div className={`${bar} h-5 w-40`} />
        <div className={`${bar} h-4 w-56 max-w-full`} />
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-4 border-t border-border px-5 py-4 s640:px-6">
          <div className={`${bar} h-4 w-2/5`} />
          <div className={`${bar} ml-auto h-3.5 w-16`} />
        </div>
      ))}
    </div>
  );
}

export default function MediaOverviewSkeleton() {
  return (
    <SkeletonPage>
      <Header action />
      <FigureStripSkeleton />
      <ListPanel rows={2} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <ListPanel rows={3} />
        <ListPanel rows={3} />
      </div>
      <div className="rounded-2xl border border-border px-5 py-5 s640:px-6">
        <div className={`${bar} h-5 w-40`} />
        <div className="admin-skeleton mt-5 h-64 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <ListPanel rows={5} />
        <ListPanel rows={5} />
      </div>
    </SkeletonPage>
  );
}
