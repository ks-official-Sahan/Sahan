import { bar, box, Header, Panel, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Under 640px each session is a stacked row (name, email, device line, status, action on the right).
function StackedRows({ count }: { count: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div className="admin-skeleton h-11" />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-4 border-t border-border px-4 py-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className={`${bar} h-4 w-28`} />
            <div className={`${bar} h-3.5 w-44 max-w-full`} />
            <div className={`${bar} h-3.5 w-40 max-w-full`} />
            <div className={`${bar} h-5 w-20`} />
          </div>
          <div className={`${bar} h-8 w-24 shrink-0`} />
        </div>
      ))}
    </div>
  );
}

// Mirrors sessions/page.tsx: toolbar + sessions list, then Force logout and Sign everyone out cards.
export default function SessionsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <section className="space-y-3">
        <div className={`${bar} h-5 w-44`} />
        <div className="flex flex-wrap items-center gap-3">
          <div className="admin-skeleton h-11 min-w-0 flex-1 basis-56 rounded-md" />
          <div className="admin-skeleton h-11 w-40 rounded-md" />
        </div>
        <div className="s640:hidden">
          <StackedRows count={3} />
        </div>
        <div className="hidden s640:block">
          <Rows count={3} />
        </div>
      </section>
      <Panel>
        <div className={`${bar} mt-1 h-4 w-72 max-w-full`} />
      </Panel>
      <Panel>
        <div className="space-y-4">
          <div className={`${bar} h-4 w-64 max-w-full`} />
          <div className={`${box} h-11`} />
          <div className={`${bar} h-4 w-72 max-w-full`} />
          <div className={`${bar} h-4 w-80 max-w-full`} />
          <div className={`${bar} h-11 w-44`} />
        </div>
      </Panel>
    </SkeletonPage>
  );
}
