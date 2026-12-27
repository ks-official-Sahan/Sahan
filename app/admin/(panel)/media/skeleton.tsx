// Mirrors media/page.tsx: header, five figures, account health, storage by
// account and kind, the upload trend, then the file lists.
import { bar, FigureStripSkeleton, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function ListPanel({ rows, thumbs = false }: { rows: number; thumbs?: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div className="space-y-2 px-5 py-5 s640:px-6">
        <div className={`${bar} h-5 w-40`} />
        <div className={`${bar} h-4 w-56 max-w-full`} />
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-4 border-t border-border px-5 py-4 s640:px-6">
          {thumbs ? <div className="admin-skeleton size-11 shrink-0 rounded-lg" /> : null}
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
      <div className="rounded-2xl border border-border">
        <div className="px-5 py-5 s640:px-6">
          <div className={`${bar} h-5 w-40`} />
          <div className={`${bar} mt-2 h-4 w-80 max-w-full`} />
          <div className="admin-skeleton mt-5 h-64 rounded-lg" />
        </div>
        <div className="flex min-h-11 items-center border-t border-border px-5 s640:px-6">
          <div className={`${bar} h-4 w-28`} />
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <ListPanel rows={5} thumbs />
        <ListPanel rows={5} thumbs />
      </div>
    </SkeletonPage>
  );
}
