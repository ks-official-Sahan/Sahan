// Mirrors /admin/works/services: back link, title with "New service group", then a table of service groups.
// Desktop (s640+): group, service count, published count, edit. Phones: group cell carries the
// "N services · x / y published" line, then edit.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ServicesSkeleton() {
  return (
    <SkeletonPage>
      <Header back action />
      <div className="overflow-hidden rounded-2xl border border-border">
        <div className="admin-skeleton h-11" />
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="flex items-center gap-4 border-t border-border px-3 py-4">
            <div className="min-w-0 flex-1 space-y-2">
              <div className={`${bar} h-4 w-2/5`} />
              <div className={`${bar} h-3 w-3/5 s640:hidden`} />
            </div>
            <div className={`${bar} hidden h-4 w-12 shrink-0 s640:block`} />
            <div className={`${bar} hidden h-4 w-16 shrink-0 s640:block`} />
            <div className={`${bar} ml-auto h-8 w-14 shrink-0`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
