// Mirrors feedback/invites/page.tsx: header, the form card, and the table of invites.
import { bar, box, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function FeedbackInvitesSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <div className="grid gap-6 s1280:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className={`${box} h-[34rem]`} />
        <div className={`${box} divide-y divide-border`}>
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="space-y-3 p-4">
              <div className={`${bar} h-4 w-40`} />
              <div className={`${bar} h-3.5 w-2/3`} />
            </div>
          ))}
        </div>
      </div>
    </SkeletonPage>
  );
}
