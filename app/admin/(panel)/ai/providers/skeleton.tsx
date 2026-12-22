// Mirrors ai/providers/page.tsx: a title, the MFA panel, then one row per provider.
import { bar, box, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ProvidersSkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-40`} />
      <div className={`${box} space-y-3 p-6`}>
        <div className={`${bar} h-4 w-2/3`} />
      </div>
      <div className={`${box} space-y-3 p-6`}>
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className={`${bar} h-6 w-full`} />
        ))}
      </div>
    </SkeletonPage>
  );
}
