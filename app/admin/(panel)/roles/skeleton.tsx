import { bar, Header, Rows, SkeletonPage } from "@/components/admin/ui/Skeleton";

// Mirrors roles/page.tsx: roles table with Add a role, then the permissions matrix with Save.
export default function RolesSkeleton() {
  return (
    <SkeletonPage>
      <Header />
      <section className="space-y-3">
        <div className={`${bar} h-5 w-16`} />
        <Rows count={4} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
        <div className={`${bar} h-10 w-28`} />
      </section>
      <section className="space-y-3">
        <div className={`${bar} h-5 w-40`} />
        <Rows count={8} />
        <div className={`${bar} h-11 w-36`} />
      </section>
    </SkeletonPage>
  );
}
