// Mirrors ai/history/page.tsx: header, the lock bar, the compare form, then the version rows.
import { bar, box, Header, Rows, SectionHead, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function HistorySkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className={`${box} h-[4.125rem]`} />
      <div className="rounded-2xl border border-border p-4 s640:p-6">
        <div className={`${bar} h-6 w-52`} />
        <div className="mt-4 grid grid-cols-1 items-end gap-4 s640:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem]">
          {[0, 1].map((index) => (
            <div key={index}>
              <div className={`${bar} h-3.5 w-24`} />
              <div className="admin-skeleton mt-2 h-11 rounded-md" />
            </div>
          ))}
          <div className={`${bar} h-11 w-24`} />
        </div>
      </div>
      <div className="space-y-4">
        <SectionHead />
        <Rows count={5} />
      </div>
    </SkeletonPage>
  );
}
