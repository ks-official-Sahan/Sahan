// Mirrors /admin/works/experience: back link, title with "Add experience", then a table.
// Desktop (s640+): company, role, period, type, published, order, edit. Phones: company cell carries
// the order buttons, published stacks its badge over Unpublish, then edit.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ExperienceSkeleton() {
  return (
    <SkeletonPage>
      <Header back action />
      <div className="overflow-hidden rounded-2xl border border-border">
        <div className="admin-skeleton h-11" />
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="flex items-center gap-4 border-t border-border px-3 py-4">
            <div className="min-w-0 flex-1 space-y-2 s640:flex-none s640:w-1/4">
              <div className={`${bar} h-4 w-3/5 max-w-full`} />
              <div className={`${bar} h-3 w-2/5 s640:hidden`} />
              <div className="flex gap-2 s640:hidden">
                <div className="admin-skeleton h-8 w-14 rounded-md" />
                <div className="admin-skeleton h-8 w-14 rounded-md" />
              </div>
            </div>
            <div className={`${bar} hidden h-4 w-1/6 s640:block`} />
            <div className={`${bar} hidden h-4 w-1/6 s640:block`} />
            <div className={`${bar} hidden h-4 w-16 s640:block`} />
            <div className="flex shrink-0 flex-col items-start gap-2 s640:flex-row s640:items-center">
              <div className={`${bar} h-6 w-20`} />
              <div className={`${bar} h-8 w-24`} />
            </div>
            <div className="hidden shrink-0 gap-2 s640:flex">
              <div className="admin-skeleton h-8 w-9 rounded-md" />
              <div className="admin-skeleton h-8 w-9 rounded-md" />
            </div>
            <div className={`${bar} ml-auto h-8 w-14 shrink-0`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
