// Mirrors media/chain/page.tsx: header, the Main upload chain's list, then one row for each type.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

const card = "rounded-2xl border border-border p-4 s640:p-6 space-y-5";

export default function UploadChainSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="max-w-4xl space-y-6">
        <div className={card}>
          <div className={`${bar} h-6 w-44`} />
          <div className="divide-y divide-border border-y border-border">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex items-center gap-3 py-3">
                <div className="admin-skeleton size-7 shrink-0 rounded-full" />
                <div className={`${bar} h-4 w-40 max-w-full`} />
                <div className={`${bar} ml-auto h-9 w-24`} />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div className={`${bar} h-6 w-28`} />
          <div className={`${bar} h-4 w-80 max-w-full`} />
          <div className="divide-y divide-border rounded-2xl border border-border">
            {[0, 1, 2, 3, 4].map((index) => (
              <div key={index} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4 s640:px-6">
                <div className="space-y-2">
                  <div className={`${bar} h-5 w-28`} />
                  <div className={`${bar} h-4 w-56 max-w-full`} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <div className={`${bar} h-11 w-64 max-w-full`} />
                  <div className={`${bar} h-11 w-32`} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}
