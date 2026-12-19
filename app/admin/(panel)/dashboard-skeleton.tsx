import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Mirrors the dashboard in page.tsx: header with Refresh, quick actions, four tiles,
// then the six-column widget grid (chart and access/activity rows, full-width traffic, pipeline and inbox).
export default function DashboardSkeleton() {
  return (
    <SkeletonPage className="space-y-6">
      <Header action />
      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className={`${bar} h-10 w-36`} />
        ))}
      </div>
      <div className="grid gap-4 s640:grid-cols-2 [@media(min-width:1280px)]:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={`${box} h-52`} />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-6">
        <div className={`${box} min-w-0 h-[23rem] lg:col-span-4`} />
        <div className={`${box} min-w-0 h-[23rem] lg:col-span-2`} />
        <div className={`${box} min-w-0 h-[30rem] lg:col-span-3`} />
        <div className={`${box} min-w-0 h-[30rem] lg:col-span-3`} />
        <div className={`${box} min-w-0 h-[63rem] lg:col-span-6`} />
        <div className={`${box} min-w-0 h-64 lg:col-span-3`} />
        <div className={`${box} min-w-0 h-64 lg:col-span-3`} />
      </div>
    </SkeletonPage>
  );
}
