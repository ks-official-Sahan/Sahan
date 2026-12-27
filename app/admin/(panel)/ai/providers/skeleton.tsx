// Mirrors ai/providers/page.tsx: header, the lock bar, the set-up providers, the closed "Not configured" group, then Search.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function ProviderRowSkeleton({ facts, answers = 0 }: { facts: number; answers?: number }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 px-4 py-4 s640:px-6 lg:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto]">
      <div className="space-y-2">
        <div className={`${bar} h-4 w-32`} />
        <div className={`${bar} h-3 w-12`} />
        <div className={`${bar} h-3 w-24`} />
      </div>
      <div className={`${bar} col-start-2 row-start-1 h-[1.625rem] w-11 lg:col-start-3`} />
      <div className="col-span-2 space-y-2.5 lg:col-span-1 lg:col-start-2 lg:row-start-1">
        {Array.from({ length: facts }, (_, index) => (
          <div key={index} className={`${bar} h-3.5 w-64 max-w-full`} />
        ))}
        {answers > 0 ? (
          <div className="grid max-w-2xl grid-cols-1 gap-x-4 gap-y-3 s640:grid-cols-2">
            {Array.from({ length: answers }, (_, index) => (
              <div key={index} className="space-y-2">
                <div className={`${bar} h-3 w-24`} />
                <div className="admin-skeleton h-9 rounded-md [@media(pointer:coarse)]:h-11" />
              </div>
            ))}
          </div>
        ) : null}
        <div className={`${bar} h-4 w-24`} />
      </div>
    </div>
  );
}

export default function ProvidersSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className={`${box} h-[4.125rem]`} />
      <div className="space-y-3">
        <div className={`${bar} h-5 w-20`} />
        <div className="divide-y divide-border rounded-2xl border border-border">
          {[0, 1].map((index) => (
            <ProviderRowSkeleton key={index} facts={2} answers={2} />
          ))}
        </div>
        <div className={`${box} h-12`} />
      </div>
      <div className="space-y-3">
        <div className={`${bar} h-5 w-16`} />
        <div className={`${bar} h-3.5 w-80 max-w-full`} />
        <div className="rounded-2xl border border-border">
          <ProviderRowSkeleton facts={1} />
        </div>
      </div>
    </SkeletonPage>
  );
}
