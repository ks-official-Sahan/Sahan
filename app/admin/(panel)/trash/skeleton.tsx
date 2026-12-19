import { Header, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Mirrors trash/page.tsx: header, then the trash table (item rows with restore and purge actions).
export default function TrashSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <Rows count={3} />
    </SkeletonPage>
  );
}
