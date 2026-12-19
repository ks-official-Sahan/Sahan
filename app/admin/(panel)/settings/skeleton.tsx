import { bar, Fields, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Mirrors settings/page.tsx: section list (one scrolling chip row on mobile, left rail from lg), then stacked sections.
export default function SettingsSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10">
        <div className="-mx-4 mb-6 flex gap-1.5 overflow-hidden border-b border-border px-4 py-2 lg:mx-0 lg:mb-0 lg:block lg:space-y-2 lg:border-0 lg:p-0">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => (
            <div key={index} className={`${bar} h-8 w-24 shrink-0 lg:w-full`} />
          ))}
        </div>
        <div className="min-w-0 max-w-4xl space-y-8">
          {[2, 3, 4].map((count, index) => (
            <section key={index} className="space-y-4 border-t border-border pt-8 first:border-t-0 first:pt-0">
              <div className={`${bar} h-5 w-40`} />
              <div className={`${bar} h-4 w-80 max-w-full`} />
              <Fields count={count} />
              <div className={`${bar} h-10 w-36`} />
            </section>
          ))}
        </div>
      </div>
    </SkeletonPage>
  );
}
