// Mirrors ai/blog/page.tsx: title, then the switch, schedule and guidance sections.
import { bar, Fields, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function BlogWriterSkeleton() {
  return (
    <SkeletonPage>
      <div className={`${bar} h-8 w-40`} />
      {[1, 2, 3].map((index) => (
        <section key={index} className="space-y-4 border-t border-border pt-8 first:border-t-0 first:pt-0">
          <div className={`${bar} h-5 w-40`} />
          <div className={`${bar} h-4 w-80 max-w-full`} />
          <Fields count={3} />
          <div className={`${bar} h-10 w-36`} />
        </section>
      ))}
    </SkeletonPage>
  );
}
