import { bar, Header, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Mirrors audit/page.tsx: header with Export CSV, filter card (4 fields + Filter), table, Older rows link.
export default function AuditSkeleton() {
  return (
    <SkeletonPage>
      <Header action />
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="w-full space-y-2 s640:w-44">
            <div className={`${bar} h-3.5 w-20`} />
            <div className="admin-skeleton h-11 rounded-md" />
          </div>
        ))}
        <div className="admin-skeleton h-11 w-full rounded-md s640:w-24" />
      </div>
      <Rows count={8} />
      <div className="flex justify-end">
        <div className={`${bar} h-4 w-24`} />
      </div>
    </SkeletonPage>
  );
}
