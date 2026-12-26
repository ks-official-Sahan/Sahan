// Mirrors ai/chains/page.tsx: header, the lock bar, the three chain cards, then the order and save cards beside them.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";
import { formAsideClass } from "@/components/admin/ui/styles";

const card = "rounded-2xl border border-border p-4 s640:p-6";

export default function ChainsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className={`${box} h-[4.125rem]`} />
      <div className={formAsideClass}>
        <div className="min-w-0 space-y-6">
          <div className={`${card} space-y-5`}>
            <div className={`${bar} h-6 w-32`} />
            <div className="divide-y divide-border border-y border-border">
              {[0, 1, 2].map((index) => (
                <div key={index} className="flex items-center gap-3 py-3">
                  <div className="admin-skeleton size-7 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className={`${bar} h-4 w-40 max-w-full`} />
                    <div className={`${bar} h-3 w-20`} />
                  </div>
                  <div className={`${bar} h-9 w-24`} />
                </div>
              ))}
            </div>
            <div className="admin-skeleton h-11 rounded-md" />
          </div>
          {[0, 1].map((index) => (
            <div key={index} className={`${card} space-y-5`}>
              <div className={`${bar} h-6 w-28`} />
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2].map((option) => (
                  <div key={option} className={`${bar} h-11 w-28`} />
                ))}
              </div>
              <div className={`${bar} h-4 w-80 max-w-full`} />
            </div>
          ))}
        </div>
        <div className="space-y-6">
          <div className={`${card} space-y-4`}>
            <div className={`${bar} h-5 w-44`} />
            {[0, 1].map((index) => (
              <div key={index} className="space-y-2">
                <div className={`${bar} h-3 w-12`} />
                <div className={`${bar} h-4 w-48 max-w-full`} />
              </div>
            ))}
          </div>
          <div className={`${card} hidden space-y-3 lg:block`}>
            <div className={`${bar} h-4 w-40`} />
            <div className={`${bar} h-12 w-full`} />
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}
