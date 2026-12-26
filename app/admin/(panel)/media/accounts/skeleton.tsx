// Mirrors media/accounts/page.tsx: header with its button, then a card for each account.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function AccountsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="max-w-4xl space-y-4">
        <div className={`${bar} h-6 w-40`} />
        {[0, 1].map((index) => (
          <div key={index} className="space-y-5 rounded-2xl border border-border p-4 s640:p-6">
            <div className="space-y-2">
              <div className={`${bar} h-5 w-44 max-w-full`} />
              <div className={`${bar} h-4 w-64 max-w-full`} />
            </div>
            <div className="grid grid-cols-1 gap-3 s640:grid-cols-2">
              <div className={`${bar} h-10 w-40`} />
              <div className={`${bar} h-10 w-40`} />
            </div>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3].map((each) => (
                <div key={each} className={`${bar} h-9 w-24`} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
