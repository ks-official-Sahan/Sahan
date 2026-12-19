// Mirrors api-clients/page.tsx: header with New client, figure strip, client cards, then the site feed sections.
import { bar, box, FigureStripSkeleton, Header, Rows, SectionHead, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ApiClientsSkeleton() {
  return (
    <SkeletonPage>
      <Header action />
      <FigureStripSkeleton />

      <div className="space-y-4">
        <SectionHead action={false} />
        <div className="grid gap-4 s640:grid-cols-2 s1280:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-4 rounded-2xl border border-border p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2">
                  <div className={`${bar} h-5 w-36`} />
                  <div className={`${bar} h-3 w-28`} />
                </div>
                <div className={`${bar} h-6 w-16`} />
              </div>
              <div className="admin-skeleton h-8 rounded-md" />
              <div className="grid grid-cols-3 gap-3">
                {[0, 1, 2].map((stat) => (
                  <div key={stat} className={`${bar} h-8`} />
                ))}
              </div>
              <div className={`${bar} h-3 w-48 border-t border-border`} />
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-4 border-t border-border pt-8">
        <div className={`${bar} h-6 w-28`} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
        <SectionHead />
        <Rows count={6} />
      </div>
      <div className={`${box} h-40`} />
    </SkeletonPage>
  );
}
