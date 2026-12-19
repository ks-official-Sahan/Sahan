// Mirrors feedback/[id]/page.tsx: back link, name with status badge, reply button, main column (message, history) and moderation aside.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function FeedbackDetailSkeleton() {
  return (
    <SkeletonPage className="space-y-6">
      <Header back action />

      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] s1280:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <div className={`${box} space-y-4 p-6`}>
            <div className="flex items-start gap-4">
              <div className="admin-skeleton size-14 shrink-0 rounded-full" />
              <div className="grid flex-1 gap-3 s640:grid-cols-2">
                <div className={`${bar} h-4 w-48`} />
                <div className={`${bar} h-4 w-32`} />
              </div>
            </div>
            <div className={`${bar} h-4 w-full`} />
            <div className={`${bar} h-4 w-5/6`} />
          </div>
          <div className={`${box} space-y-4 p-6`}>
            <div className={`${bar} h-5 w-28`} />
            <div className="admin-skeleton h-16 rounded-xl" />
          </div>
        </div>

        <div className="space-y-6">
          <div className={`${box} space-y-4 p-6`}>
            <div className={`${bar} h-5 w-24`} />
            <div className="admin-skeleton h-11 rounded-md" />
            <div className={`${bar} h-11 w-full rounded-full`} />
          </div>
          <div className={`${box} space-y-4 p-6`}>
            <div className={`${bar} h-5 w-20`} />
            <div className={`${bar} h-4 w-40`} />
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}
