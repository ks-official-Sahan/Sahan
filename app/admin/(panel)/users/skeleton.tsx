import { bar, box, Fields, Header, Panel, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Under 640px each account is a stacked row (name, email, last sign-in, badges, action on the right).
function StackedRows({ count }: { count: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div className="admin-skeleton h-11" />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-4 border-t border-border px-4 py-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className={`${bar} h-4 w-28`} />
            <div className={`${bar} h-3.5 w-44 max-w-full`} />
            <div className={`${bar} h-3.5 w-36 max-w-full`} />
            <div className="flex flex-wrap gap-1.5">
              <div className={`${bar} h-5 w-16`} />
              <div className={`${bar} h-5 w-20`} />
            </div>
          </div>
          <div className={`${bar} h-9 w-24 shrink-0`} />
        </div>
      ))}
    </div>
  );
}

// Mirrors users/page.tsx: account list with filters, open invitations, two add cards, sign-in link.
export default function UsersSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <section className="space-y-3">
        <div className={`${bar} h-5 w-28`} />
        <div className="flex flex-wrap gap-3">
          <div className="admin-skeleton h-11 w-full max-w-full rounded-md s640:w-96" />
          <div className="admin-skeleton h-11 w-40 rounded-md" />
          <div className="admin-skeleton h-11 w-40 rounded-md" />
          <div className="admin-skeleton h-11 w-44 rounded-md" />
        </div>
        <div className="s640:hidden">
          <StackedRows count={3} />
        </div>
        <div className="hidden s640:block">
          <Rows count={3} />
        </div>
      </section>
      <section className="space-y-3">
        <div className={`${bar} h-5 w-40`} />
        <Rows count={1} />
      </section>
      <section className="space-y-3">
        <div className={`${bar} h-5 w-28`} />
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel>
            <Fields count={2} />
            <div className={`${box} mt-5 h-5 w-64 max-w-full border-0`} />
            <div className={`${bar} mt-6 h-11 w-40`} />
          </Panel>
          <Panel>
            <Fields count={3} />
            <div className={`${bar} mt-5 h-3.5 w-48`} />
            <div className="mt-3 space-y-3">
              {[0, 1].map((index) => (
                <div key={index} className="flex items-start gap-2">
                  <div className="admin-skeleton mt-0.5 size-4 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className={`${bar} h-3.5 w-56 max-w-full`} />
                    <div className={`${bar} h-3 w-72 max-w-full`} />
                  </div>
                </div>
              ))}
            </div>
            <div className={`${bar} mt-6 h-11 w-36`} />
          </Panel>
        </div>
      </section>
      <Panel>
        <div className="flex gap-2">
          <div className="admin-skeleton h-11 min-w-0 flex-1 rounded-md" />
          <div className={`${bar} h-11 w-24 shrink-0`} />
        </div>
      </Panel>
    </SkeletonPage>
  );
}
