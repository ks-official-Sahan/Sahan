// Mirrors ai/topics/page.tsx: a title, the add form's summary, then the queue.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function TopicsSkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-40`} />
      <div className={`${box} h-14`} />
      {[0, 1, 2].map((index) => (
        <div key={index} className={`${box} h-24`} />
      ))}
    </SkeletonPage>
  );
}
