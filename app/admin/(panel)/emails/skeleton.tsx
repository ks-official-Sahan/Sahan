// Mirrors emails/page.tsx: header, sending-status summary card, status and type filters, email table.
// The table keeps When and Subject on phones, where the When cell wraps to several lines, so those rows are tall.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

function EmailRows({ count }: { count: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div className="admin-skeleton h-11" />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-4 border-t border-border px-3 py-4 s640:py-5">
          <div className="w-20 shrink-0 space-y-1.5 s640:w-28">
            <div className={`${bar} h-4 w-16 s640:w-24`} />
            <div className={`${bar} h-4 w-12 s640:hidden`} />
            <div className={`${bar} h-3 w-20 s640:hidden`} />
            <div className={`${bar} h-3 w-14 s640:hidden`} />
          </div>
          <div className={`${bar} hidden h-4 w-40 s640:block`} />
          <div className="min-w-0 flex-1">
            <div className={`${bar} h-4 w-4/5`} />
          </div>
          <div className={`${bar} hidden h-5 w-16 s640:block`} />
          <div className="hidden space-y-1.5 s640:block">
            <div className={`${bar} h-4 w-24`} />
            <div className={`${bar} h-3 w-20`} />
          </div>
          <div className={`${bar} h-6 w-16 shrink-0`} />
        </div>
      ))}
    </div>
  );
}

export default function EmailsSkeleton() {
  return (
    <SkeletonPage>
      <Header />

      <div className={`${box} grid gap-6 p-6 s640:grid-cols-3`}>
        {[0, 1, 2].map((index) => (
          <div key={index} className="space-y-3">
            <div className={`${bar} h-4 w-28`} />
            <div className={`${bar} h-5 w-40 max-w-full`} />
            <div className={`${bar} h-3.5 w-full max-w-64`} />
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-4">
        {[0, 1].map((index) => (
          <div key={index} className="space-y-2">
            <div className={`${bar} h-3.5 w-14`} />
            <div className="admin-skeleton h-11 w-36 rounded-md s640:w-44" />
          </div>
        ))}
        <div className={`${bar} h-11 w-20`} />
      </div>

      <EmailRows count={8} />
    </SkeletonPage>
  );
}
