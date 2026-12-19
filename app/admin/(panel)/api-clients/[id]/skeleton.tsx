// Mirrors api-clients/[id]/page.tsx: header with Rotate/Revoke, usage tiles and chart, credentials card, feed, history.
import { bar, box, Header, Rows, SectionHead, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ApiClientSkeleton() {
  return (
    <SkeletonPage className="w-full max-w-5xl space-y-10">
      <Header back action />

      <div className="space-y-3">
        <div className={`${bar} h-5 w-24`} />
        <div className={`${bar} h-4 w-[32rem] max-w-full`} />
        <div className="grid gap-4 s640:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div key={index} className={`${box} h-28`} />
          ))}
        </div>
        <div className="admin-skeleton h-40 rounded-md" />
        <div className={`${bar} h-4 w-36`} />
      </div>

      <div className="space-y-4 rounded-2xl border border-border p-6">
        <div className={`${bar} h-5 w-28`} />
        <div className="admin-skeleton h-11 w-full max-w-md rounded-md" />
        <div className={`${bar} h-3 w-80 max-w-full`} />
      </div>

      <div className="space-y-6 border-t border-border pt-8">
        <div className={`${bar} h-6 w-20`} />
        <SectionHead action={false} />
        <Rows count={6} />
      </div>
    </SkeletonPage>
  );
}
