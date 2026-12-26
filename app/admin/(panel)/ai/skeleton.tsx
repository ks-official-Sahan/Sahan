// Mirrors ai/page.tsx: header, the status band, the two answer orders, provider health, the lock bar.
import { bar, box, Header, SectionHead, SkeletonPage, StatusBandSkeleton } from "@/components/admin/ui/Skeleton";

export default function AiSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <StatusBandSkeleton />
      <div className="space-y-4">
        <SectionHead />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {[0, 1].map((index) => (
            <div key={index} className="space-y-5 rounded-2xl border border-border p-6">
              <div className="space-y-2">
                <div className={`${bar} h-5 w-16`} />
                <div className={`${bar} h-4 w-72 max-w-full`} />
              </div>
              <div className="flex gap-3">
                <div className="admin-skeleton size-[1.625rem] shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2 pt-1">
                  <div className={`${bar} h-4 w-40`} />
                  <div className={`${bar} h-3 w-56 max-w-full`} />
                </div>
              </div>
              <div className="border-t border-border pt-4">
                <div className={`${bar} h-3 w-64 max-w-full`} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <div className={`${bar} h-5 w-36`} />
        <div className={`${bar} h-3 w-80 max-w-full`} />
        <div className="divide-y divide-border rounded-2xl border border-border">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex items-center gap-4 px-4 py-3.5 s640:px-5">
              <div className={`${bar} h-4 w-32`} />
              <div className={`${bar} ml-auto h-9 w-20`} />
            </div>
          ))}
        </div>
      </div>
      <div className={`${box} h-[4.125rem]`} />
    </SkeletonPage>
  );
}
