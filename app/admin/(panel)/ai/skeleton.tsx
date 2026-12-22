// Mirrors ai/page.tsx: title, then two purpose cards side by side (stacked on mobile).
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function AiSkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-24`} />

      <div className="grid gap-6 s768:grid-cols-2">
        {[0, 1].map((index) => (
          <div key={index} className={`${box} space-y-4 p-6`}>
            <div className={`${bar} h-5 w-20`} />
            <div className={`${bar} h-4 w-72 max-w-full`} />
            <div className={`${bar} h-4 w-48`} />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
