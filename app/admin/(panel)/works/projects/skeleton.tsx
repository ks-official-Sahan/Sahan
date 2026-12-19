// Mirrors /admin/works/projects: back link, title with "Add project", then a table.
// Columns: title (+ category/status, feature and order controls below lg), published (badge + button),
// featured (s640+), order (lg+), edit.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ProjectsSkeleton() {
  return (
    <SkeletonPage>
      <Header back action />
      <div className="overflow-hidden rounded-2xl border border-border">
        <div className="admin-skeleton h-11" />
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className="flex items-center gap-4 border-t border-border px-3 py-4">
            <div className="min-w-0 flex-1 space-y-2 s640:flex-none s640:w-2/5">
              <div className={`${bar} h-4 w-3/5 max-w-full`} />
              <div className={`${bar} h-3 w-2/5 lg:hidden`} />
              <div className="flex gap-2 s640:hidden">
                <div className="admin-skeleton h-8 w-20 rounded-md" />
              </div>
              <div className="flex gap-2 lg:hidden">
                <div className="admin-skeleton h-8 w-9 rounded-md" />
                <div className="admin-skeleton h-8 w-9 rounded-md" />
              </div>
            </div>
            <div className={`${bar} hidden h-4 w-20 shrink-0 lg:block`} />
            <div className={`${bar} hidden h-4 w-20 shrink-0 lg:block`} />
            <div className="flex shrink-0 flex-col items-start gap-2 s640:flex-row s640:items-center">
              <div className={`${bar} h-6 w-20`} />
              <div className={`${bar} h-8 w-24`} />
            </div>
            <div className={`${bar} hidden h-8 w-20 shrink-0 s640:block`} />
            <div className={`${bar} hidden h-8 w-16 shrink-0 lg:block`} />
            <div className={`${bar} ml-auto h-8 w-14 shrink-0`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
