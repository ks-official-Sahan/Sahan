// Mirrors /admin/works/services/create: back link, title, then one card with a single name field and a submit button.
import { bar, Header, SkeletonPage } from "@/components/admin/ui/Skeleton";

export default function ServiceCreateSkeleton() {
  return (
    <SkeletonPage className="w-full max-w-2xl space-y-6">
      <Header back />
      <div className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div>
          <div className={`${bar} h-3.5 w-16`} />
          <div className="admin-skeleton mt-2 h-11 rounded-md" />
        </div>
        <div className="admin-skeleton h-11 w-40 rounded-full" />
      </div>
    </SkeletonPage>
  );
}
