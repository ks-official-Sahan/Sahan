import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

/** Mirrors chatbot/knowledge/page.tsx: header with Refresh now, the search-by-meaning bar, the filters, the list of parts. */
export default function KnowledgeSkeleton() {
  return (
    <SkeletonPage>
      <Header action />
      <div className={`${box} h-28 s768:h-[5.5rem]`} />
      <div className="grid grid-cols-2 items-end gap-4 s768:grid-cols-[minmax(0,1fr)_12rem_10rem_auto]">
        <div className="col-span-2 space-y-2.5 s768:col-span-1">
          <div className={`${bar} h-3.5 w-14`} />
          <div className="admin-skeleton h-11 rounded-md" />
        </div>
        {[0, 1].map((index) => (
          <div key={index} className="space-y-2.5">
            <div className={`${bar} h-3.5 w-10`} />
            <div className="admin-skeleton h-11 rounded-md" />
          </div>
        ))}
        <div className={`${bar} h-11 w-20`} />
      </div>
      <div className="space-y-3">
        <div className={`${bar} h-4 w-44`} />
        <div className="divide-y divide-border rounded-2xl border border-border">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div key={index} className="space-y-3 px-4 py-4 s640:px-6 s640:py-5">
              <div className="flex items-center gap-2">
                <div className={`${bar} h-4 w-48`} />
                <div className={`${bar} h-5 w-16`} />
              </div>
              <div className={`${bar} h-3.5 w-full max-w-[70ch]`} />
              <div className={`${bar} h-3.5 w-2/3 max-w-[48ch]`} />
              <div className={`${bar} h-3.5 w-40`} />
            </div>
          ))}
        </div>
      </div>
    </SkeletonPage>
  );
}
