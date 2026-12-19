// Mirrors the Content index: title and description, then a grid of five page
// cards (title, two summary lines, and the section count line below), two
// columns from 640px.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ContentSkeleton() {
  return (
    <SkeletonPage className="space-y-8">
      <Header />
      <ul className="grid gap-4 s640:grid-cols-2">
        {Array.from({ length: 5 }, (_, index) => (
          <li key={index} className="rounded-2xl border border-border p-5">
            <div className={`${bar} h-5 w-32`} />
            <div className="mt-3 space-y-2">
              <div className={`${bar} h-3.5 w-full`} />
              <div className={`${bar} h-3.5 w-3/4`} />
            </div>
            <div className={`${bar} mt-4 h-3 w-40`} />
          </li>
        ))}
      </ul>
    </SkeletonPage>
  );
}
