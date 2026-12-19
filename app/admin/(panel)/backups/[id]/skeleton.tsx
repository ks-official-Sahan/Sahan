// Mirrors backups/[id]/page.tsx: header with Verify, figure strip, tables list, restore steps and form.
import { bar, FigureStripSkeleton, Header, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function BackupSkeleton() {
  return (
    <SkeletonPage>
      <Header back action />
      <FigureStripSkeleton />
      <div className="space-y-3 border-t border-border pt-8">
        <div className={`${bar} h-5 w-16`} />
        <Rows count={8} />
      </div>
      <div className="space-y-4 border-t border-border pt-8">
        <div className={`${bar} h-5 w-20`} />
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className={`${bar} h-3.5 w-[34rem] max-w-full`} />
        ))}
        <div className="admin-skeleton h-11 w-full max-w-xs rounded-md" />
        <div className="admin-skeleton h-12 w-48 rounded-full" />
      </div>
    </SkeletonPage>
  );
}
