// Mirrors a media record: back link and title; from 1024px a preview and facts
// card on the left and the edit-details form on the right (stacked below). The
// preview is 16:9, as the real one is. The in-use notice sits above the form.
import { bar, box, Fields, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function MediaDetailSkeleton() {
  return (
    <SkeletonPage className="space-y-8">
      <Header back />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <div className={`${box} aspect-video`} />
          <div className="rounded-2xl border border-border p-6">
            <div className={`${bar} h-5 w-24`} />
            <div className="mt-4 divide-y divide-border">
              {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className="flex items-center justify-between gap-4 py-2.5">
                  <div className={`${bar} h-4 w-20`} />
                  <div className={`${bar} h-4 w-32`} />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-6">
          <div className={`${box} h-36`} />
          <div className="rounded-2xl border border-border p-6">
            <div className={`${bar} mb-5 h-5 w-32`} />
            <Fields count={3} />
            <div className={`${bar} mt-6 h-11 w-32`} />
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}
