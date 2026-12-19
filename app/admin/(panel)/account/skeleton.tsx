import { bar, box, Fields, Header, Panel, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Mirrors account/page.tsx: one column until 1280px, then two columns (forms left, security right).
const card = "rounded-2xl border border-border p-6";

// A labelled line with a status badge on the right (Authenticator app, Passkeys, Recovery codes).
function StatusLine() {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className={`${bar} h-4 w-32`} />
      <div className={`${bar} h-6 w-14`} />
    </div>
  );
}

export default function AccountSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="grid items-start gap-8 [@media(min-width:1280px)]:grid-cols-2">
        <div className="space-y-8">
          <Panel>
            <Fields count={3} />
            <div className={`${bar} mt-6 h-11 w-40`} />
          </Panel>
          <Panel>
            <Fields count={2} />
            <div className={`${bar} mt-6 h-11 w-48`} />
          </Panel>
          <Panel>
            <Fields count={2} />
            <div className={`${bar} mt-6 h-11 w-36`} />
          </Panel>
        </div>
        <div className="space-y-8">
          <Panel help={false}>
            <div className="space-y-4">
              <div className={`${bar} h-4 w-full max-w-md`} />
              <div className={`${bar} h-4 w-3/4 max-w-full`} />
              <StatusLine />
              <div className={`${bar} h-3.5 w-56 max-w-full`} />
              <div className={`${bar} h-9 w-36`} />
              <div className="space-y-3 border-t border-border pt-4">
                <StatusLine />
                <div className={`${bar} h-3.5 w-64 max-w-full`} />
                <div className={`${box} h-14`} />
                <div className={`${box} h-14`} />
                <div className="flex flex-wrap items-center gap-2">
                  <div className="admin-skeleton h-11 w-48 rounded-md" />
                  <div className={`${bar} h-11 w-28`} />
                </div>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <StatusLine />
                <div className={`${bar} h-3.5 w-72 max-w-full`} />
                <div className={`${bar} h-9 w-44`} />
              </div>
            </div>
          </Panel>
          <Panel>
            <Fields count={1} />
            <div className={`${bar} mt-6 h-11 w-64 max-w-full`} />
          </Panel>
          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className={`${bar} h-5 w-28`} />
              <div className={`${bar} h-9 w-40`} />
            </div>
            <div className="mt-5 divide-y divide-border">
              {[0, 1, 2].map((index) => (
                <div key={index} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className={`${bar} h-4 w-36`} />
                    <div className={`${bar} h-3.5 w-56 max-w-full`} />
                  </div>
                  <div className={`${bar} h-8 w-20 shrink-0`} />
                </div>
              ))}
            </div>
          </div>
          <div className={card}>
            <div className={`${bar} h-5 w-36`} />
            <div className="mt-2 space-y-2">
              <div className={`${bar} h-3.5 w-full`} />
              <div className={`${bar} h-3.5 w-11/12`} />
              <div className={`${bar} h-3.5 w-2/3`} />
            </div>
            <div className="mt-5 space-y-5">
              {[0, 1].map((index) => (
                <div key={index} className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className={`${bar} h-4 w-40`} />
                    <div className={`${bar} h-3.5 w-56 max-w-full`} />
                  </div>
                  <div className={`${bar} h-11 w-28 shrink-0`} />
                </div>
              ))}
            </div>
          </div>
          <div className={card}>
            <div className={`${bar} h-5 w-32`} />
            <div className="mt-2 space-y-2">
              <div className={`${bar} h-3.5 w-full`} />
              <div className={`${bar} h-3.5 w-2/3`} />
            </div>
            <div className="mt-5 space-y-2">
              <div className={`${bar} h-3.5 w-20`} />
              <div className="flex gap-2">
                <div className="admin-skeleton h-11 min-w-0 flex-1 rounded-md" />
                <div className={`${bar} h-11 w-24 shrink-0`} />
              </div>
              <div className={`${bar} h-3 w-72 max-w-full`} />
            </div>
            <div className={`${bar} mt-5 h-11 w-44`} />
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}
