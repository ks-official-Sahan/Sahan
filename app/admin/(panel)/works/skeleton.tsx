// Mirrors /admin/works: title and description, then a 1-column (2-column from s768) grid of four link cards.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function WorksSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="grid grid-cols-1 gap-4 s768:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${box} p-5`}>
            <div className={`${bar} h-5 w-28`} />
            <div className={`${bar} mt-2 h-4 w-3/4 max-w-full`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
